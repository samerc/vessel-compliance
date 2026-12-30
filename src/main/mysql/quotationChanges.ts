import type { Pool, RowDataPacket } from 'mysql2/promise'
import { fleetShare } from '../../shared/premium'
import { resolvePolicySurveyWarranty } from '../../shared/surveyWarranty'
import type { QuotationChange, QuotationChanges } from '../../shared/types'

// What changed in a quotation since it was last approved, or since the revision before it. Both
// sides are read as facts: content by name, never by id (a revision has new ids for everything).
// Every table cloneQuotationJunctions copies and every QUOTATION_CONTENT_COLS column is read here:
// a new one must be added, or the approver is not told about it.

/** One item of a quotation */
export interface Fact {
  section: string
  name: string
  /** Short values, shown as before -> after */
  values: Record<string, string>
  /** Its wording: only "wording changed" is shown */
  text?: string
}

type Row = RowDataPacket

const str = (v: unknown): string => (v == null ? '' : String(v).trim())
const plain = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
/** Wording as compared: an empty paragraph is no wording */
const wording = (v: unknown): string => (plain(str(v)) ? str(v) : '')
const short = (v: unknown, max = 90): string => {
  const t = plain(str(v))
  return t.length > max ? `${t.slice(0, max - 3)}...` : t
}
const num = (v: unknown): string => {
  if (v == null || v === '') return ''
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : str(v)
}
const money = (v: unknown, currency: unknown): string =>
  num(v) && [str(currency), num(v)].filter(Boolean).join(' ')
const yes = (v: unknown): string => (v == null || v === '' || Number(v) === 0 ? '' : 'Yes')
const day = (v: unknown): string => {
  if (!v) return ''
  if (!(v instanceof Date)) return str(v)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(v.getDate())}/${p(v.getMonth() + 1)}/${v.getFullYear()}`
}
/** warWarranty -> War warranty */
const words = (key: string): string => {
  const t = key
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .toLowerCase()
    .trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const json = (v: unknown): unknown => {
  try {
    return typeof v === 'string' ? JSON.parse(v) : v
  } catch {
    return null
  }
}
const entries = (v: unknown): [string, unknown][] => {
  const o = json(v)
  return o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o) : []
}

/** What a policy took of a quotation with alternatives or options */
export interface TakenChoice {
  alternativeId?: string | null
  lolOptionId?: string | null
  agreedValueOptionId?: string | null
  /** The subjectivities kept in the conversion (their ids), null = all of them */
  subjectivities?: string[] | null
  /** The survey warranties as worded in the conversion, null = as in the quotation */
  surveys?: { id: string; text: string }[] | null
}

/** The survey warranties a policy prints: those worded in the conversion instead of the
 *  quotation's. One left as it was keeps its own values (days, deadline...) */
export function takenSurveys(
  rows: Row[],
  texts: { id: string; text: string }[]
): { id: string; row: Row | undefined; own: Record<string, unknown> | null }[] {
  return texts
    .filter((t) => t.text.trim())
    .map((t, i) => {
      const row = rows.find((r) => r.id === t.id)
      const now =
        row &&
        resolvePolicySurveyWarranty({
          text: str(row.custom_text) || row.text,
          daysValue: row.days_value,
          deadlineValue: row.deadline_value,
          eventValue: row.event_value,
          surveyorValue: row.surveyor_value,
          dateOfSurveyValue: row.date_of_survey_value
        })
      const same = now?.trim() === t.text.trim()
      return {
        id: t.id,
        row,
        own: same
          ? null
          : {
              text: t.text,
              custom_text: null,
              deadline_value: null,
              days_value: null,
              event_value: null,
              surveyor_value: null,
              date_of_survey_value: null,
              vessel_scope: null,
              alternative_id: null,
              order_index: i
            }
      }
    })
}

/** The figures of what was taken, as the quotation's and its vessels' own (their columns) */
export function takenFigures(
  q: Row,
  vessels: Row[],
  took: { alt?: Row; altPremiums: Row[]; hull: boolean; lol?: Row; agreed?: Row }
): { quotation: Record<string, unknown>; vessels: Record<string, Record<string, unknown>> } {
  const { alt, altPremiums, hull, lol, agreed } = took
  const own: Record<string, unknown> = {}
  const each: Record<string, Record<string, unknown>> = Object.fromEntries(
    vessels.map((v) => [v.id as string, {}])
  )
  const n = vessels.length
  const round = (x: number): number => Math.round(x * 100) / 100
  const quoted = vessels.map((v) => ({ premiumAmount: Number(v.premium_amount) || 0 }))
  const share = (amount: number, i: number): number =>
    n > 1 ? round(fleetShare(amount, quoted, quoted[i])) : amount

  // Premium, as vesselTechnical (shared/premium.ts) finds it for the policy
  const matrix = altPremiums.filter((r) => r.premium_amount != null)
  const flat = alt?.premium_amount ?? lol?.premium_amount
  let premium: number | null = null
  if (matrix.length && (hull || n > 1)) {
    const amounts = vessels.map((v, i) => {
      const cell = matrix.find((r) => r.quotation_vessel_id === v.id)
      if (cell) return Number(cell.premium_amount)
      if (!hull) return 0
      return alt?.premium_amount != null
        ? share(Number(alt.premium_amount), i)
        : Number(v.premium_amount ?? share(Number(q.premium_amount) || 0, i))
    })
    premium = round(amounts.reduce((s, a) => s + a, 0))
    vessels.forEach((v, i) => (each[v.id].premium_amount = n > 1 ? amounts[i] : null))
  } else if (flat != null) {
    premium = Number(flat)
    vessels.forEach(
      (v, i) => (each[v.id].premium_amount = n > 1 ? share(premium as number, i) : null)
    )
  }
  if (premium != null) {
    own.premium_amount = premium
    // Pro rata: the annual premium keeps its proportion
    const before = Number(q.premium_amount) || 0
    if (before && Number(q.annual_premium_amount))
      own.annual_premium_amount = round((Number(q.annual_premium_amount) * premium) / before)
  }

  const limit = lol || (alt?.lol_amount != null ? alt : null)
  if (limit) {
    own.limit_of_liability_amount = lol ? lol.amount : alt!.lol_amount
    const currency = lol ? lol.currency : alt!.lol_currency
    if (currency) own.limit_of_liability_currency = currency
    own.limit_of_liability_vessel_amounts = null
  }

  const value = agreed
    ? [agreed.amount, agreed.currency]
    : hull && alt?.agreed_value != null && n <= 1
      ? [alt.agreed_value, alt.agreed_value_currency]
      : null
  if (value) {
    own.agreed_value = value[0]
    if (value[1]) own.agreed_value_currency = value[1]
    for (const v of vessels) each[v.id].agreed_value = n > 1 ? value[0] : null
  }
  if (hull && alt) own.hull_clause_id = alt.hull_clause_id
  return { quotation: own, vessels: each }
}

/** Everything a quotation says, by name. With `taken`, only what a policy took of it: one cover,
 *  as policyCover.ts settles the policy's own copy */
export async function quotationFacts(pool: Pool, id: string, taken?: TakenChoice): Promise<Fact[]> {
  const all = async (sql: string): Promise<Row[]> => (await pool.query<Row[]>(sql, [id]))[0]
  const of = (table: string, order = 'order_index'): Promise<Row[]> =>
    all(`SELECT * FROM ${table} WHERE quotation_id = ? ORDER BY ${order}`)
  /** Items chosen from a settings list, with the list's own columns as m_* */
  const from = (table: string, master: string, key: string, cols: string[]): Promise<Row[]> =>
    all(
      `SELECT t.*, ${cols.map((c) => `m.${c} AS m_${c}`).join(', ')}
         FROM ${table} t LEFT JOIN ${master} m ON m.id = t.${key} WHERE t.quotation_id = ?`
    )

  const [
    [q],
    vessels,
    hullAlts,
    hullPremiums,
    piAlts,
    piPremiums,
    discounts,
    subjectivities,
    agreedTexts,
    warConditions,
    tradingIntros,
    hullConditions,
    hullAdditional,
    hullCustom,
    clauses,
    additional,
    warranties,
    customWarranties,
    deductibles,
    textDeductibles,
    exclusions,
    customExclusions,
    surveys,
    assureds,
    subLimits,
    sections,
    countries,
    instalments,
    information,
    cargoClauses,
    cargoCustom,
    agreedOptions,
    lolOptions
  ] = await Promise.all([
    all(
      `SELECT q.*, hc.name AS m_hull, ic.name AS m_iv, ci.name AS m_cargo, e.name AS m_customer
         FROM quotations q
         LEFT JOIN hull_clauses hc ON hc.id = q.hull_clause_id
         LEFT JOIN hull_clauses ic ON ic.id = q.iv_clause_id
         LEFT JOIN cargo_institute_clauses ci ON ci.id = q.cargo_clause_id
         LEFT JOIN entities e ON e.id = q.customer_entity_id
        WHERE q.id = ?`
    ),
    all(
      `SELECT qv.*, v.name AS m_name FROM quotation_vessels qv
         LEFT JOIN vessels v ON v.id = qv.vessel_id
        WHERE qv.quotation_id = ? ORDER BY qv.order_index`
    ),
    all(
      `SELECT a.*, c.name AS m_name FROM quotation_hull_alternatives a
         LEFT JOIN hull_clauses c ON c.id = a.hull_clause_id
        WHERE a.quotation_id = ? ORDER BY a.order_index`
    ),
    all(
      `SELECT p.* FROM quotation_hull_alt_vessel_premiums p
         JOIN quotation_hull_alternatives a ON a.id = p.alternative_id WHERE a.quotation_id = ?`
    ),
    of('quotation_pi_alternatives'),
    all(
      `SELECT p.* FROM quotation_pi_alt_vessel_premiums p
         JOIN quotation_pi_alternatives a ON a.id = p.alternative_id WHERE a.quotation_id = ?`
    ),
    of('quotation_discounts'),
    from('quotation_subjectivities', 'pi_subjectivities', 'pi_subjectivity_id', ['text']),
    from('quotation_agreed_value_items', 'hull_agreed_value_texts', 'hull_text_id', ['text']),
    from('quotation_war_conditions', 'war_conditions', 'war_condition_id', ['text']),
    of('quotation_trading_intros'),
    from('quotation_hull_conditions', 'hull_clause_conditions', 'hull_condition_id', [
      'condition_number',
      'text'
    ]),
    from(
      'quotation_hull_additional_conditions',
      'hull_additional_conditions',
      'hull_additional_condition_id',
      ['title', 'text']
    ),
    of('quotation_hull_custom_conditions'),
    from('quotation_clauses', 'pi_clauses', 'pi_clause_id', [
      'clause_number',
      'name',
      'description'
    ]),
    from('quotation_additional_clauses', 'pi_additional_clauses', 'pi_additional_clause_id', [
      'title',
      'text'
    ]),
    from('quotation_warranties', 'pi_warranties', 'pi_warranty_id', ['text']),
    of('quotation_custom_warranties'),
    of('quotation_deductibles'),
    of('quotation_text_deductibles'),
    from('quotation_exclusions', 'pi_exclusions', 'pi_exclusion_id', ['text']),
    of('quotation_custom_exclusions'),
    from('quotation_survey_warranties', 'survey_warranty_templates', 'template_id', [
      'title',
      'text'
    ]),
    all(
      `SELECT a.*, e.name AS m_name, g.name AS m_group, ea.address_line1 AS m_address
         FROM quotation_assureds a
         LEFT JOIN entities e ON e.id = a.entity_id
         LEFT JOIN entity_addresses ea ON ea.id = a.address_id AND ea.entity_id = a.entity_id
         LEFT JOIN quotation_assured_groups g ON g.id = a.group_id
        WHERE a.quotation_id = ? ORDER BY a.order_index`
    ),
    of('quotation_sub_limits', 'id'),
    of('quotation_custom_sections'),
    of('quotation_excluded_countries', 'name'),
    of('quotation_instalments', 'instalment_number'),
    of('quotation_information'),
    from('quotation_cargo_clauses', 'cargo_clauses', 'cargo_clause_id', ['title', 'text']),
    of('quotation_cargo_custom_clauses'),
    of('quotation_agreed_value_options'),
    of('quotation_lol_options')
  ])
  if (!q) throw new Error('The quotation was not found')
  if (taken?.subjectivities) {
    const kept = subjectivities.filter((s) => taken.subjectivities!.includes(s.id))
    subjectivities.splice(0, subjectivities.length, ...kept)
  }
  if (taken?.surveys) {
    const printed = takenSurveys(surveys, taken.surveys)
    surveys.splice(
      0,
      surveys.length,
      ...printed.map(({ row, own }) => (own ? { ...row, ...own } : row) as Row)
    )
  }
  if (taken) {
    const hullAlt = hullAlts.find((a) => a.id === taken.alternativeId && !a.vessel_scope_id)
    const alt = hullAlt || piAlts.find((a) => a.id === taken.alternativeId)
    const only = (list: Row[], keep: (r: Row) => boolean): void =>
      void list.splice(0, list.length, ...list.filter(keep))
    const figures = takenFigures(q, vessels, {
      alt,
      altPremiums: [...hullPremiums, ...piPremiums].filter((r) => r.alternative_id === alt?.id),
      hull: !!hullAlt,
      lol: lolOptions.find((o) => o.id === taken.lolOptionId),
      agreed: agreedOptions.find((o) => o.id === taken.agreedValueOptionId)
    })
    Object.assign(q, figures.quotation)
    for (const v of vessels) Object.assign(v, figures.vessels[v.id])
    if (taken.lolOptionId) lolOptions.length = 0
    if (taken.agreedValueOptionId) agreedOptions.length = 0
    if (alt) {
      if (hullAlt) {
        q.m_hull = hullAlt.m_name
        only(hullAlts, (a) => a.id === alt.id || !!a.vessel_scope_id)
        Object.assign(hullAlt, { premium_amount: null })
        if (vessels.length <= 1) Object.assign(hullAlt, { agreed_value: null })
        only(
          hullPremiums,
          (r) => r.alternative_id !== alt.id && hullAlts.some((a) => a.id === r.alternative_id)
        )
      } else {
        piAlts.length = 0
        piPremiums.length = 0
      }
      const others = new Set(hullAlts.map((a) => a.id as string))
      for (const list of [
        hullConditions,
        hullAdditional,
        hullCustom,
        clauses,
        additional,
        warranties,
        customWarranties,
        deductibles,
        textDeductibles,
        exclusions,
        customExclusions,
        surveys
      ])
        only(
          list,
          (r) => !r.alternative_id || r.alternative_id === alt.id || others.has(r.alternative_id)
        )
      // The same item shared and for this alternative: its own wording is the one that prints
      if (!hullAlt)
        for (const [list, key] of [
          [clauses, 'pi_clause_id'],
          [warranties, 'pi_warranty_id'],
          [exclusions, 'pi_exclusion_id'],
          [additional, 'pi_additional_clause_id']
        ] as [Row[], string][])
          only(
            list,
            (r) =>
              !!r.alternative_id ||
              !r[key] ||
              !list.some(
                (o) =>
                  o.alternative_id === alt.id &&
                  o[key] === r[key] &&
                  str(o.vessel_scope) === str(r.vessel_scope)
              )
          )
    }
  }

  const facts: Fact[] = []
  const add = (
    section: string,
    name: string,
    values: Record<string, string> = {},
    text?: unknown
  ): void => void facts.push({ section, name, values, text: wording(text) })

  // ---- Names behind the ids ----
  const vesselNames = new Map<string, string>()
  vessels.forEach((v, i) =>
    vesselNames.set(v.id, str(v.m_name || v.name || v.vessel_label) || `Vessel ${i + 1}`)
  )
  const byLabel = new Map(vessels.map((v) => [str(v.vessel_label), vesselNames.get(v.id) || '']))
  const vesselName = (vid: string): string => vesselNames.get(vid) || 'removed vessel'
  const altNames = new Map<string, string>()
  hullAlts.forEach((a, i) => altNames.set(a.id, str(a.label) || `Alternative ${i + 1}`))
  piAlts.forEach((a, i) => altNames.set(a.id, str(a.label) || `Alternative ${i + 1}`))
  const scope = (raw: unknown): string => {
    const ids = json(raw)
    return Array.isArray(ids) ? ids.map(vesselName).sort().join(', ') : ''
  }
  /** Where an item applies. With one alternative its name says nothing */
  const place = (r: Row): Record<string, string> => ({ vessels: scope(r.vessel_scope) })
  const under = (r: Row, name: string): string =>
    r.alternative_id && altNames.size > 1
      ? `${name} (${altNames.get(r.alternative_id) || 'removed alternative'})`
      : name
  const perVessel = (raw: unknown, label: string, currency?: unknown): Record<string, string> =>
    Object.fromEntries(
      entries(raw).map(([vid, v]) => [`${label} for ${vesselName(vid)}`, money(v, currency)])
    )
  /** An item named by its own text */
  const byText = (section: string, r: Row, text: unknown, values = {}): void =>
    add(section, under(r, short(text) || 'No text'), { ...values, ...place(r) }, text)

  // ---- The quotation itself ----
  const cur = q.premium_currency
  const discount = (type: unknown, percent: unknown, amount: unknown): string =>
    str(type) && str(type) !== 'percentage'
      ? money(amount, cur)
      : num(percent) && `${num(percent)}%`
  add('Premium', 'Premium', { '': money(q.premium_amount, cur) })
  add('Premium', 'Currency', { '': str(cur) })
  add('Premium', 'Previous premium', { '': money(q.previous_premium_amount, cur) })
  add('Premium', 'Rate', { '': num(q.premium_rate), type: str(q.premium_type) })
  add('Premium', 'Pro rata', {
    '': yes(q.is_pro_rata),
    'annual premium': money(q.annual_premium_amount, cur),
    months: num(q.pro_rata_months)
  })
  add('Premium', 'Text under the premium', {}, q.premium_additional_text)
  add(
    'Premium',
    'No claim bonus',
    {
      '': yes(q.ncb_enabled),
      discount: discount(q.ncb_discount_type, q.ncb_discount_percent, q.ncb_discount_amount)
    },
    q.ncb_text
  )
  add(
    'Premium',
    str(q.upcc_title) || 'UPCC',
    {
      '': yes(q.cpc_enabled),
      discount: discount(q.cpc_discount_type, q.cpc_discount_percent, q.cpc_discount_amount)
    },
    q.cpc_text
  )
  add('Premium', 'Non-refundable', {
    '': words(str(q.non_refundable_type)),
    percent: num(q.non_refundable_percent)
  })
  add(
    'Premium',
    'Outstanding premium',
    {
      '': yes(q.outstanding_premium_enabled),
      bold: yes(q.outstanding_premium_bold),
      underlined: yes(q.outstanding_premium_underline)
    },
    q.outstanding_premium_text
  )
  add(
    'Premium',
    'Full premium on loss',
    { '': yes(q.full_premium_loss_enabled) },
    q.full_premium_loss_text
  )
  add('Premium', 'Number of instalments', { '': num(q.num_instalments) })
  add(
    'Limits and values',
    'Limit of liability',
    {
      '': money(q.limit_of_liability_amount, q.limit_of_liability_currency),
      ...perVessel(q.limit_of_liability_vessel_amounts, 'limit', q.limit_of_liability_currency),
      'premium shown per limit': yes(q.lol_show_premium)
    },
    q.limit_of_liability_text
  )
  add('Limits and values', 'Agreed value', { '': money(q.agreed_value, q.agreed_value_currency) })
  add('Limits and values', 'Increased value', {
    included: yes(q.iv_enabled),
    '': money(q.iv_value, q.iv_currency),
    premium: money(q.iv_premium_amount, cur),
    'previous premium': money(q.previous_iv_premium_amount, cur),
    clause: str(q.m_iv)
  })
  add(
    'Limits and values',
    'Insured value',
    { '': money(q.insured_value_amount, q.insured_value_currency) },
    q.insured_value_text
  )
  add('General', 'Title', { '': str(q.title) })
  add('General', 'Renewal', { '': yes(q.is_renewal) })
  add('General', 'Period', {}, q.period_text)
  add('General', 'Validity', { '': num(q.validity_days) && `${num(q.validity_days)} days` })
  add('General', 'Customer', {
    '': str(q.m_customer),
    type: str(q.customer_type),
    'c/o': str(q.co_name)
  })
  add('General', 'Addresses shown', { '': yes(q.show_addresses) })
  add(
    'General',
    'Sanctions clause',
    { '': str(q.sanctions_clause_version) },
    q.sanctions_text_override
  )
  add('General', 'Days for the subjectivities', { '': num(q.subjectivity_days) })
  const order = json(q.section_order)
  add(
    'General',
    'Order of the sections',
    {},
    // The custom sections of a revision have other ids
    Array.isArray(order) ? order.map((s) => str(s).replace(/^custom:.*/, 'custom')).join(' ') : ''
  )
  for (const [k, v] of entries(q.section_texts_override))
    add('Texts', words(k), {}, typeof v === 'string' ? v : JSON.stringify(v))
  add('Conditions', 'Hull clauses', { '': str(q.m_hull) })
  add('Conditions', 'Cargo clauses', { '': str(q.m_cargo) })
  add('Deductibles', 'VDR deductible', { '': yes(q.vdr_deductible_enabled) })
  add(
    'Deductibles',
    'Aggregate deductible',
    { '': yes(q.deductible_aggregate_enabled) },
    q.deductible_aggregate_text
  )
  add('Trading', 'Trading warranty', {}, q.trading_warranty_intro)
  add('Trading', 'Excluded countries shown', { '': yes(q.trading_show_excluded) })
  add('Trading', 'Due diligence countries shown', { '': yes(q.trading_show_ddq_list) })
  add('Trading', 'Due diligence warranties shown', { '': yes(q.trading_show_ddq_warranties) })
  add('Trading', 'Israel clause shown', { '': yes(q.trading_show_israel) })
  add('Trading', 'Additional trading text', {}, q.trading_custom_text)
  add(
    'Trading',
    'Own trading wording',
    { '': yes(q.trading_custom_mode) },
    q.trading_custom_wording
  )
  add('Voyage', 'Loading port', { '': str(q.port_of_loading) })
  add('Voyage', 'Destination', { '': str(q.port_of_destination) })
  add('Voyage', str(q.estimated_type) || 'ETD', { '': day(q.estimated_departure) })
  add('Voyage', 'Voyage', {}, q.voyage_text)
  add('Voyage', 'Subject matter', {}, q.subject_matter)
  add('Voyage', 'Any other vessel', { '': str(q.any_other_vessel) })
  add('War', 'War excess', {
    '': yes(q.war_excess_enabled),
    amount: money(q.war_excess_amount, cur),
    rate: num(q.war_excess_rate)
  })
  add('War', 'Section 2 only', { '': yes(q.war_section2_only) })
  add('War', 'Section 1', {}, q.war_section1_text)
  add('War', 'Section 2', {}, q.war_section2_text)
  add('War', 'Combined limit', {}, q.war_combined_limit_text)

  // ---- Vessels, alternatives, options ----
  for (const v of vessels)
    add('Vessels', vesselName(v.id), {
      premium: money(v.premium_amount, cur),
      'agreed value': money(v.agreed_value, v.agreed_value_currency || q.agreed_value_currency),
      'increased value': money(v.iv_value, v.agreed_value_currency || q.iv_currency),
      'war excess': money(v.war_excess_amount, cur),
      'section 1 premium': money(v.war_section1_premium, cur),
      'section 2 premium': money(v.war_section2_premium, cur),
      'previous premium': money(v.previous_premium, cur),
      'previous section 1 premium': money(v.previous_section1_premium, cur),
      'previous section 2 premium': money(v.previous_section2_premium, cur),
      'without NCB': yes(v.ncb_excluded),
      'NCB %': num(v.ncb_percent),
      'without UPCC': yes(v.upcc_excluded),
      'UPCC %': num(v.upcc_percent),
      // Read from the vessel's record when linked: only what was typed here
      ...(v.vessel_id
        ? {}
        : {
            IMO: str(v.imo_number),
            built: str(v.built_year),
            rebuilt: str(v.rebuilt_year),
            GT: num(v.gross_tonnage),
            flag: str(v.flag),
            type: str(v.vessel_type),
            class: str(v.classification),
            'call sign': str(v.call_sign)
          })
    })
  for (const a of hullAlts)
    add('Alternatives', altNames.get(a.id)!, {
      clauses: str(a.m_name),
      premium: money(a.premium_amount, cur),
      'agreed value': money(a.agreed_value, a.agreed_value_currency),
      vessel: a.vessel_scope_id ? vesselName(a.vessel_scope_id) : '',
      'left out of the shared conditions': Number(a.include_in_shared ?? 1) ? '' : 'Yes'
    })
  for (const a of piAlts)
    add('Alternatives', altNames.get(a.id)!, {
      premium: money(a.premium_amount, cur),
      limit: money(a.lol_amount, a.lol_currency)
    })
  for (const p of [...hullPremiums, ...piPremiums])
    if (p.premium_amount != null)
      add(
        'Alternatives',
        `${altNames.get(p.alternative_id)}, ${vesselName(p.quotation_vessel_id)}`,
        { premium: money(p.premium_amount, cur) }
      )
  const option = (section: string, what: string, list: Row[]): void =>
    list.forEach((o, i) =>
      add(section, str(o.label) || `${what} ${i + 1}`, {
        amount: money(o.amount, o.currency),
        premium: money(o.premium_amount, cur)
      })
    )
  option('Limits and values', 'Agreed value option', agreedOptions)
  option('Limits and values', 'Limit option', lolOptions)
  for (const s of subLimits)
    add(
      'Limits and values',
      short(s.text) || 'Sub-limit',
      { '': money(s.amount, s.currency) },
      s.text
    )
  for (const d of discounts)
    add(
      'Premium',
      str(d.label) || 'Discount',
      {
        '': discount(d.discount_type, d.percent, d.amount),
        section: str(d.target_section),
        'not taken off the premium': yes(d.exclude_from_premium)
      },
      d.text
    )
  for (const i of instalments)
    add(
      'Premium',
      `Instalment ${i.instalment_number}`,
      {
        days: str(i.days_from_inception),
        'non-refundable': yes(i.non_refundable),
        'non-refundable %': num(i.non_refundable_percent)
      },
      i.description
    )

  // ---- Lists ----
  for (const a of assureds)
    add('Assureds', `${str(a.m_name || a.name) || 'No name'}${a.role ? ` (${str(a.role)})` : ''}`, {
      vessel: byLabel.get(str(a.vessel_label)) || str(a.vessel_label),
      group: str(a.m_group),
      address: str(a.entity_id ? a.m_address : a.address_text)
    })
  for (const c of clauses)
    add(
      'Clauses',
      under(c, [str(c.m_clause_number), str(c.m_name)].filter(Boolean).join(' ') || 'Clause'),
      place(c),
      c.description_override || c.m_description
    )
  for (const c of additional) {
    const text = c.custom_text || c.m_text
    add('Additional clauses', under(c, str(c.m_title) || short(text)), place(c), text)
  }
  for (const c of hullConditions) {
    const text = c.text_override || c.m_text
    const name = [str(c.m_condition_number), short(text)].filter(Boolean).join(' ')
    add(
      'Conditions',
      under(c, name || 'Condition'),
      {
        amount: num(c.amount),
        ...perVessel(c.vessel_amounts, 'amount'),
        section: str(c.condition_section),
        ...place(c)
      },
      text
    )
  }
  for (const c of hullAdditional) {
    const text = c.text_override || c.m_text
    add(
      'Additional conditions',
      under(c, str(c.m_title) || short(text) || 'Condition'),
      { amount: num(c.amount), ...place(c) },
      text
    )
  }
  for (const c of hullCustom)
    add(
      'Additional conditions',
      under(c, str(c.title) || short(c.text) || 'Condition'),
      place(c),
      c.text
    )
  for (const c of warConditions) byText('Conditions', c, c.text_override || c.m_text)
  for (const c of cargoClauses) {
    const text = c.text_override || c.m_text
    add(
      'Conditions',
      str(c.m_title) || short(text) || 'Clause',
      { amount: num(c.amount), section: str(c.section) },
      text
    )
  }
  for (const c of cargoCustom) byText('Conditions', c, c.text, { section: str(c.section) })
  for (const w of warranties) byText('Warranties', w, w.m_text)
  for (const w of customWarranties) byText('Warranties', w, w.text)
  for (const s of surveys) {
    const text = s.custom_text || s.text || s.m_text
    add(
      'Survey warranties',
      under(s, str(s.m_title) || short(text) || 'Survey warranty'),
      {
        deadline: str(s.deadline_value),
        days: str(s.days_value),
        event: str(s.event_value),
        surveyor: str(s.surveyor_value),
        'date of survey': day(s.date_of_survey_value),
        ...place(s)
      },
      text
    )
  }
  for (const d of deductibles)
    add(
      'Deductibles',
      under(d, str(d.title) || short(d.description) || 'Deductible'),
      {
        '': money(d.amount, d.currency),
        [short(d.secondary_description, 50) || 'second amount']: money(
          d.secondary_amount,
          d.currency
        ),
        ...perVessel(d.vessel_amounts, 'amount', d.currency),
        ...perVessel(d.vessel_secondary_amounts, 'second amount', d.currency),
        previous: money(d.previous_amount, d.currency),
        'previous second amount': money(d.previous_secondary_amount, d.currency),
        ...place(d)
      },
      d.description
    )
  for (const d of textDeductibles)
    add(
      'Deductibles',
      under(d, str(d.title) || short(d.text) || 'Deductible'),
      {
        ...Object.fromEntries(entries(d.field_values).map(([k, v]) => [k, num(v)])),
        ...place(d)
      },
      d.text
    )
  for (const e of exclusions) byText('Exclusions', e, e.custom_text || e.m_text)
  for (const e of customExclusions) byText('Exclusions', e, e.text)
  for (const s of subjectivities) byText('Subjectivities', s, s.text || s.m_text)
  for (const t of agreedTexts) {
    const part = str(t.section) === 'iv' ? 'increased value' : 'hull'
    byText('Limits and values', t, t.text || t.m_text, { part })
  }
  for (const t of tradingIntros) byText('Trading', t, t.text)
  for (const c of countries)
    add('Countries', str(c.name), { list: str(c.list_type).replace(/_/g, ' ') })
  for (const s of sections) add('Own sections', str(s.title) || short(s.text), {}, s.text)
  for (const i of information) add('Information', short(i.text) || 'No text', {}, i.text)
  return facts
}

const shown = (values: Record<string, string>): string =>
  Object.entries(values)
    .filter(([, v]) => v)
    .map(([k, v]) => (k ? `${k} ${v}` : v))
    .join(', ')

const same = (a: Fact, b: Fact): boolean =>
  (a.text || '') === (b.text || '') &&
  [...new Set([...Object.keys(a.values), ...Object.keys(b.values)])].every(
    (k) => (a.values[k] || '') === (b.values[k] || '')
  )

export function compareFacts(before: Fact[], after: Fact[]): QuotationChange[] {
  const key = (f: Fact): string => `${f.section}\n${f.name}`
  const group = (facts: Fact[]): Map<string, Fact[]> => {
    const m = new Map<string, Fact[]>()
    for (const f of facts) m.set(key(f), [...(m.get(key(f)) || []), f])
    return m
  }
  const [a, b] = [group(before), group(after)]
  const out: QuotationChange[] = []
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    // The same item may be there twice (for other vessels): what is equal is set aside first
    const was = [...(a.get(k) || [])]
    const now = (b.get(k) || []).filter((f) => {
      const i = was.findIndex((w) => same(w, f))
      if (i >= 0) was.splice(i, 1)
      return i < 0
    })
    const [section, name] = k.split('\n')
    for (let i = 0; i < Math.max(was.length, now.length); i++) {
      const [w, n] = [was[i], now[i]]
      if (!w) out.push({ section, name, kind: 'added', to: shown(n.values) })
      else if (!n) out.push({ section, name, kind: 'removed', from: shown(w.values) })
      else {
        for (const f of new Set([...Object.keys(w.values), ...Object.keys(n.values)])) {
          const [from, to] = [w.values[f] || '', n.values[f] || '']
          if (from !== to)
            out.push({ section, name: f ? `${name}, ${f}` : name, kind: 'changed', from, to })
        }
        if ((w.text || '') !== (n.text || '')) out.push({ section, name, kind: 'wording' })
      }
    }
  }
  return out
}

/** Keeps what an approved quotation says before it is opened again */
export async function keepApprovedContent(pool: Pool, id: string): Promise<void> {
  const facts = await quotationFacts(pool, id)
  await pool.execute(
    'UPDATE quotations SET approved_content = ?, updated_at = updated_at WHERE id = ?',
    [JSON.stringify(facts), id]
  )
}

/** War conditions name the listed areas and the T&C by a placeholder. Only what is shown is made
 *  readable: the facts are kept as they are at the approval and at a policy's review */
const withoutPlaceholders = <T>(changes: T): T =>
  JSON.parse(
    JSON.stringify(changes)
      .replace(/\{jwla_code\}/g, 'JWLA')
      .replace(/\{jwla_date\}/g, '(date)')
      .replace(/\{tc_text\}/g, 'Terms & Conditions')
  )

/** What changed since the last approval, or since the revision before. null = nothing to compare */
export async function quotationChanges(pool: Pool, id: string): Promise<QuotationChanges | null> {
  const [[q]] = await pool.query<Row[]>(
    `SELECT q.approved_content AS kept,
            (SELECT p.id FROM quotations p
              WHERE p.revision_group_id = q.revision_group_id AND p.deleted_at IS NULL
                AND p.revision_number < q.revision_number
              ORDER BY p.revision_number DESC LIMIT 1) AS previous
       FROM quotations q WHERE q.id = ?`,
    [id]
  )
  if (!q || (!q.kept && !q.previous)) return null
  const [before, after, [[prev]]] = await Promise.all([
    q.kept ? (JSON.parse(q.kept) as Fact[]) : quotationFacts(pool, q.previous),
    quotationFacts(pool, id),
    pool.query<Row[]>('SELECT revision_number AS n FROM quotations WHERE id = ?', [q.previous])
  ])
  const since = q.kept
    ? 'it was approved'
    : Number(prev?.n)
      ? `revision R${prev.n}`
      : 'the original quotation'
  return { since, changes: withoutPlaceholders(compareFacts(before, after)) }
}
