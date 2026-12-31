// Renewal quotations: one engine for every Renew button (Renewals page, policy detail).
//
// For each vessel the renewal starts from (in order):
//   1. a policy converted in the app  -> its quotation, its stored premium (before discounts)
//      and its NCB / UPCC rates;
//   2. a filled-in vessel record      -> the last quotation of that cover with the vessel
//      (approved / exported / converted, at most 18 months old), with the record's premium,
//      discounts and values (the record wins where they differ);
//   3. nothing                        -> the vessel is added with its details only.
// The clicked vessel's quotation is the base. Vessels from other quotations are brought in
// with their own terms (an item only they had is scoped to them). Alternatives are settled:
// the renewal starts from the one each vessel took. Pro-rata vessels renew for a year.
import { randomUUID as uuidv4 } from 'crypto'
import type { RowDataPacket } from 'mysql2/promise'
import { QUOTATION_CONTENT_COLS } from './adapter'
import { policyCoverId } from '../../shared/policyCover'
import { piCoverage } from '../../shared/scanPolicies'
import type { MySQLAdapter } from './adapter'
import type { QuotationLolOption } from './rowTypes'

type Val = string | number | boolean | null
import {
  fleetShare,
  parseRecordRate,
  premiumBreakdown,
  round2,
  shortPeriodDays,
  vesselTechnical
} from '../../shared/premium'
import type { PremiumContext, PremiumDiscountSource } from '../../shared/premium'
import { localTodayISO, renewalPeriodText } from '../../shared/renewal'
import type {
  Quotation,
  QuotationVessel,
  QuotationPIAlternative,
  QuotationHullAlternative,
  QuotationAgreedValueOption,
  QuotationDiscount,
  RenewalDifference,
  RenewalPlan,
  RenewalRequest,
  RenewalVesselPlan,
  VesselAssured
} from '../../shared/types'

type Exec = Awaited<ReturnType<MySQLAdapter['fkOff']>>

/** Item tables scoped by vessel (vessel_scope = JSON array of quotation_vessels ids, empty =
 *  every vessel); `alt` = also hangs off an alternative (alternative_id). Same list as the
 *  quotation copy (cloneQuotationJunctions). */
const ITEM_TABLES: { table: string; alt: boolean }[] = [
  { table: 'quotation_subjectivities', alt: false },
  { table: 'quotation_agreed_value_items', alt: false },
  { table: 'quotation_war_conditions', alt: false },
  { table: 'quotation_trading_intros', alt: false },
  { table: 'quotation_hull_conditions', alt: true },
  { table: 'quotation_hull_additional_conditions', alt: true },
  { table: 'quotation_hull_custom_conditions', alt: true },
  { table: 'quotation_clauses', alt: true },
  { table: 'quotation_additional_clauses', alt: true },
  { table: 'quotation_warranties', alt: true },
  { table: 'quotation_custom_warranties', alt: true },
  { table: 'quotation_deductibles', alt: true },
  { table: 'quotation_text_deductibles', alt: true },
  { table: 'quotation_exclusions', alt: true },
  { table: 'quotation_custom_exclusions', alt: true },
  { table: 'quotation_survey_warranties', alt: true }
]
/** Columns that never decide whether two items are the same item */
const NON_KEY_COLS = new Set([
  'id',
  'quotation_id',
  'order_index',
  'vessel_scope',
  'alternative_id',
  'created_at',
  'updated_at',
  'is_auto_populated',
  'previous_amount',
  'previous_secondary_amount'
])
/** Per-vessel amount maps: an item with another amount for one vessel keeps one row */
const AMOUNT_MAP: Record<string, { amount: string; map: string }[]> = {
  quotation_hull_conditions: [{ amount: 'amount', map: 'vessel_amounts' }],
  quotation_deductibles: [
    { amount: 'amount', map: 'vessel_amounts' },
    { amount: 'secondary_amount', map: 'vessel_secondary_amounts' }
  ]
}

const GA_CONDITION_ID = 'a51f779d-e5fb-4fd6-88d5-728f22a08ed6'
const SOURCE_STATUSES = ['approved', 'exported', 'converted']

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.002)
const money = (n: number | null | undefined): string =>
  n == null
    ? '-'
    : Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const parseScope = (raw: unknown): string[] => {
  if (!raw) return []
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}
const parseMap = (raw: unknown): Record<string, number> => {
  if (!raw) return {}
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** A record's war rate as the quotation keeps it (a percent: 0.03 = 0.03%): "0.03%", "0.0003"
 *  (a fraction) or "0.03" */
export function parseWarRate(raw: unknown): number | null {
  if (raw == null) return null
  const s = String(raw).replace(',', '.').trim()
  if (s === '') return null
  const hasPct = s.includes('%')
  const n = Number(s.replace('%', '').trim())
  if (!Number.isFinite(n) || n <= 0) return null
  const pct = hasPct ? n : n < 0.01 ? n * 100 : n
  return pct > 0 && pct <= 1 ? Math.round(pct * 10000) / 10000 : null
}

interface SourceQuotation {
  q: Quotation
  row: RowDataPacket
  vessels: QuotationVessel[]
  piAlts: QuotationPIAlternative[]
  hullAlts: QuotationHullAlternative[]
  lolOptions: QuotationLolOption[]
  avOptions: QuotationAgreedValueOption[]
  discounts: QuotationDiscount[]
  altVesselPrems: Record<string, number>
  ctx: PremiumContext
  /** pro-rata: annual / charged */
  annualFactor: number
}

interface RecordValues {
  vdpId: string
  currency: string | null
  start: string | null
  end: string | null
  /** Yearly premium of a policy shorter than a year, when entered */
  annualPremium: number | null
  /** Yearly premium before NCB / UPCC, when the record's premium is the one after them */
  beforeDiscount: number | null
  values: Record<string, { amount: number | null; text: string | null }>
}

interface Altern {
  kind: 'pi' | 'hull' | 'lol' | 'av'
  id: string
  label: string
  premium: number | null
}

/** Everything create() needs per vessel (the dialog sees `plan`) */
interface VesselWork {
  plan: RenewalVesselPlan
  src: SourceQuotation | null
  srcQv: QuotationVessel | null
  record: RecordValues | null
  alts: Altern[]
  /** H&M / main premium before discounts (annual) and this vessel's IV premium */
  main: number | null
  iv: number | null
  ncb: number | null
  upcc: number | null
}

export class RenewalEngine {
  constructor(private db: MySQLAdapter) {}

  private get pool(): NonNullable<MySQLAdapter['pool']> {
    if (!this.db.pool) throw new Error('DB not connected')
    return this.db.pool
  }

  private async rows(sql: string, values: Val[] = []): Promise<RowDataPacket[]> {
    const [r] = await this.pool.query(sql, values)
    return r as RowDataPacket[]
  }

  // ── Loading ────────────────────────────────────────────────────────────────────────

  private srcCache = new Map<string, SourceQuotation | null>()

  private async loadSource(id: string): Promise<SourceQuotation | null> {
    if (this.srcCache.has(id)) return this.srcCache.get(id)!
    const q = await this.db.getQuotation(id)
    if (!q) {
      this.srcCache.set(id, null)
      return null
    }
    const [row] = await this.rows('SELECT * FROM quotations WHERE id = ?', [id])
    const [vessels, piAlts, hullAlts, lolOptions, avOptions, discounts, hp, pp] = await Promise.all(
      [
        this.db.getQuotationVessels(id),
        this.db.getQuotationPIAlternatives(id),
        this.db.getQuotationHullAlternatives(id),
        this.db.getQuotationLolOptions(id),
        this.db.getQuotationAgreedValueOptions(id),
        this.db.getQuotationDiscounts(id),
        this.db.getHullAltVesselPremiums(id),
        this.db.getPIAltVesselPremiums(id)
      ]
    )
    const altVesselPrems: Record<string, number> = {}
    for (const r of [...(hp || []), ...(pp || [])])
      if (r.premiumAmount != null)
        altVesselPrems[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
    const ctx: PremiumContext = {
      quotation: q,
      vessels,
      piAlts,
      hullAlts,
      lolOptions: lolOptions.map((o) => ({
        id: o.id,
        label: o.label ?? null,
        amount: Number(o.amount) || 0,
        currency: o.currency,
        premiumAmount: num(o.premiumAmount),
        order: o.order
      })),
      altVesselPrems,
      discounts
    }
    let annualFactor = 1
    if (q.isProRata) {
      const annual = num(q.annualPremiumAmount)
      const charged = num(q.premiumAmount)
      if (annual && charged) annualFactor = annual / charged
      else if (num(q.proRataMonths)) annualFactor = 12 / Number(q.proRataMonths)
    }
    const s: SourceQuotation = {
      q,
      row,
      vessels,
      piAlts,
      hullAlts,
      lolOptions,
      avOptions,
      discounts,
      altVesselPrems,
      ctx,
      annualFactor
    }
    this.srcCache.set(id, s)
    return s
  }

  /** The vessel's active record of this cover with its values by characteristic name */
  private async loadRecord(vesselId: string, typeId: string): Promise<RecordValues | null> {
    const recs = await this.rows(
      `SELECT vdp.id, vdp.currency, vdp.policy_document_id, vdp.annual_premium,
              vdp.premium_before_discount,
              (SELECT vpv.value_date FROM vessel_policy_values vpv
                 JOIN policy_type_characteristics c ON c.id = vpv.characteristic_id
                WHERE vpv.policy_id = vdp.id AND c.field_type = 'date' AND LOWER(c.name) LIKE '%end%'
                LIMIT 1) AS end_date
         FROM vessel_dynamic_policies vdp
        WHERE vdp.vessel_id = ? AND vdp.policy_type_id = ? AND vdp.status = 'active'
        ORDER BY end_date DESC LIMIT 1`,
      [vesselId, typeId]
    )
    const r = recs[0]
    if (!r) return null
    const vals = await this.rows(
      `SELECT c.name, c.field_type, vpv.value_amount, vpv.value_text, vpv.value_date
         FROM vessel_policy_values vpv
         JOIN policy_type_characteristics c ON c.id = vpv.characteristic_id
        WHERE vpv.policy_id = ?`,
      [r.id]
    )
    const values: RecordValues['values'] = {}
    let start: string | null = null
    let end: string | null = null
    for (const v of vals) {
      const name = String(v.name || '')
      if (v.field_type === 'date') {
        const d = v.value_date ? String(v.value_date).slice(0, 10) : null
        if (/end/i.test(name)) end = d
        else if (/incep|start/i.test(name)) start = d
        continue
      }
      values[name] = {
        amount: num(v.value_amount),
        text:
          v.value_text != null && String(v.value_text).trim() !== '' ? String(v.value_text) : null
      }
    }
    return {
      vdpId: r.id,
      currency: r.currency || null,
      start,
      end,
      annualPremium: num(r.annual_premium) || null,
      beforeDiscount: num(r.premium_before_discount) || null,
      values
    }
  }

  private recAmount(rec: RecordValues | null, name: string): number | null {
    const v = rec?.values[name]
    if (!v) return null
    const n = v.amount ?? num(v.text)
    return n != null && n > 0 ? n : null
  }

  /** The last quotation of this cover with the vessel (a record has no link to one) */
  private async lastQuotationFor(
    vesselId: string,
    typeId: string,
    imo: string | null,
    name: string
  ): Promise<string | null> {
    // A vessel typed into the quotation by hand has no registry link: its IMO (else its name)
    const r = await this.rows(
      `SELECT q.id FROM quotations q
         JOIN quotation_vessels qv ON qv.quotation_id = q.id
          AND (qv.vessel_id = ? OR (qv.vessel_id IS NULL AND (
                (? <> '' AND qv.imo_number = ?) OR (? = '' AND UPPER(TRIM(qv.name)) = ?))))
        WHERE q.quotation_type_id = ? AND q.deleted_at IS NULL
          AND q.status IN (${SOURCE_STATUSES.map(() => '?').join(', ')})
          AND q.quotation_date >= DATE_SUB(CURDATE(), INTERVAL 18 MONTH)
        ORDER BY q.quotation_date DESC, q.revision_number DESC, q.created_at DESC LIMIT 1`,
      [
        vesselId,
        imo || '',
        imo || '',
        imo || '',
        name.trim().toUpperCase(),
        typeId,
        ...SOURCE_STATUSES
      ]
    )
    return r[0]?.id || null
  }

  /** The vessel's row in a quotation: linked to the registry, else by IMO (else name) */
  private matchQv(
    src: SourceQuotation,
    vesselId: string,
    imo: string | null,
    name: string
  ): QuotationVessel | null {
    const linked = src.vessels.find((x) => x.vesselId === vesselId)
    if (linked) return linked
    const loose = src.vessels.filter((x) => !x.vesselId)
    const byImo = imo ? loose.find((x) => x.imoNumber && String(x.imoNumber) === String(imo)) : null
    if (byImo) return byImo
    const nm = name.trim().toUpperCase()
    const byName = !imo ? loose.find((x) => (x.name || '').trim().toUpperCase() === nm) : null
    if (byName) return byName
    return src.vessels.length === 1 ? src.vessels[0] : null
  }

  /** A renewal quotation already made for this cover */
  private async existingRenewal(
    vesselId: string,
    typeId: string,
    vdpId: string | null,
    policyId: string | null,
    endDate: string | null,
    sourceQuotationId: string | null
  ): Promise<{ id: string; ref: string } | null> {
    const linked = await this.rows(
      `SELECT q.id, q.reference_number FROM quotations q
         JOIN quotation_vessels qv ON qv.quotation_id = q.id
        WHERE q.deleted_at IS NULL AND q.quotation_type_id = ?
          AND ((qv.renews_vdp_id IS NOT NULL AND qv.renews_vdp_id = ?)
            OR (qv.renews_policy_document_id IS NOT NULL AND qv.renews_policy_document_id = ?)
            OR (q.renewed_from_policy_id IS NOT NULL AND q.renewed_from_policy_id = ? AND qv.vessel_id = ?))
        ORDER BY q.created_at DESC LIMIT 1`,
      [typeId, vdpId || '', policyId || '', policyId || '', vesselId]
    )
    if (linked[0]) return { id: linked[0].id, ref: linked[0].reference_number }
    if (!endDate) return null
    // Made before the links existed: a renewal of this cover with the vessel, dated within
    // 6 months before the cover ends (as the Renewals page finds it)
    const r = await this.rows(
      `SELECT q.id, q.reference_number FROM quotations q
         JOIN quotation_vessels qv ON qv.quotation_id = q.id AND qv.vessel_id = ?
        WHERE q.quotation_type_id = ? AND q.deleted_at IS NULL AND q.is_renewal = TRUE
          AND q.quotation_date >= DATE_SUB(?, INTERVAL 6 MONTH) AND q.id <> ?
        ORDER BY q.quotation_date DESC, q.created_at DESC LIMIT 1`,
      [vesselId, typeId, endDate, sourceQuotationId || '']
    )
    return r[0] ? { id: r[0].id, ref: r[0].reference_number } : null
  }

  /** The alternatives of a quotation the user picks from (2 or more), with this vessel's price */
  private alternativesOf(src: SourceQuotation, qv: QuotationVessel | null): Altern[] {
    const cell = (altId: string, fallback: unknown): number | null => {
      const c = qv ? src.altVesselPrems[`${altId}:${qv.id}`] : undefined
      if (c != null) return round2(c * src.annualFactor)
      const f = num(fallback)
      if (f == null) return null
      const share = src.vessels.length > 1 && qv ? fleetShare(f, src.vessels, qv) : f
      return round2(share * src.annualFactor)
    }
    if (src.piAlts.length >= 2)
      return src.piAlts.map((a, i) => ({
        kind: 'pi',
        id: a.id,
        label: a.label || `Alternative ${i + 1}`,
        premium: cell(a.id, a.premiumAmount)
      }))
    const shared = src.hullAlts.filter((a) => !a.vesselScopeId)
    if (shared.length >= 2)
      return shared.map((a, i) => ({
        kind: 'hull',
        id: a.id,
        label: a.label || `Alternative ${i + 1}`,
        premium: cell(a.id, a.premiumAmount)
      }))
    if (src.lolOptions.length >= 2)
      return src.lolOptions.map((o, i) => ({
        kind: 'lol',
        id: o.id,
        label: o.label || `Limit ${money(num(o.amount))}` || `Option ${i + 1}`,
        premium: cell(o.id, o.premiumAmount)
      }))
    if (src.avOptions.length >= 2)
      return src.avOptions.map((o, i) => ({
        kind: 'av',
        id: o.id,
        label: o.label || `Agreed value ${money(num(o.amount))}` || `Option ${i + 1}`,
        premium: cell(o.id, o.premiumAmount)
      }))
    return []
  }

  /** The quotation's premium for this vessel under an alternative, split into the main
   *  premium and its IV share (annual) */
  private quotedPremium(
    src: SourceQuotation,
    qv: QuotationVessel | null,
    alt: Altern | null
  ): { main: number; iv: number } {
    const q = src.q
    const vessel = qv || src.vessels[0]
    if (!vessel) return { main: round2((num(q.premiumAmount) || 0) * src.annualFactor), iv: 0 }
    const altId = alt && (alt.kind === 'pi' || alt.kind === 'hull') ? alt.id : ''
    const lolId = alt && alt.kind === 'lol' ? alt.id : ''
    let total: number
    if (alt && alt.kind === 'av') total = alt.premium ?? 0
    else total = vesselTechnical(src.ctx, vessel, altId, lolId) * src.annualFactor
    const iv =
      q.ivEnabled && num(q.ivPremiumAmount)
        ? fleetShare(Number(q.ivPremiumAmount), src.vessels, vessel) * src.annualFactor
        : 0
    if (alt && alt.kind === 'av') return { main: round2(total), iv: round2(iv) }
    return { main: round2(total - iv), iv: round2(iv) }
  }

  /** The quotation's NCB / UPCC rate for this vessel (null = none) */
  private quotedRates(
    src: SourceQuotation,
    qv: QuotationVessel | null
  ): { ncb: number | null; upcc: number | null; ncbAmount: boolean; upccAmount: boolean } {
    const q = src.q
    const ncbOn = !!q.ncbEnabled && !qv?.ncbExcluded
    const upccOn = !!q.upccEnabled && !qv?.upccExcluded
    const ncbAmount = ncbOn && q.ncbDiscountType === 'amount'
    const upccAmount = upccOn && q.upccDiscountType === 'amount'
    return {
      ncb: ncbOn && !ncbAmount ? (num(qv?.ncbPercent) ?? num(q.ncbDiscountPercent)) || null : null,
      upcc:
        upccOn && !upccAmount ? (num(qv?.upccPercent) ?? num(q.upccDiscountPercent)) || null : null,
      ncbAmount,
      upccAmount
    }
  }

  private rateSource(ncb: number | null, upcc: number | null): PremiumDiscountSource {
    return {
      ncbEnabled: ncb != null,
      ncbDiscountType: 'percentage',
      ncbDiscountPercent: ncb,
      upccEnabled: upcc != null,
      upccDiscountType: 'percentage',
      upccDiscountPercent: upcc
    }
  }

  /** The quotation's figures for this vessel that a record also holds */
  private async quotedValues(
    src: SourceQuotation,
    qv: QuotationVessel | null,
    /** A converted policy: only the conditions it prints (its clause, its alternative) */
    printed?: { clauseId: string | null; altId: string | null }
  ): Promise<Record<string, number | null>> {
    const q = src.q
    const single = src.vessels.length <= 1
    const out: Record<string, number | null> = {
      'H&M Value': num(qv?.agreedValue) ?? (single ? num(q.agreedValue) : null),
      'IV Value': num(qv?.ivValue) ?? (single ? num(q.ivValue) : null),
      'Sum Insured': num(qv?.agreedValue) ?? (single ? num(q.agreedValue) : null),
      'Limit of Liability':
        (qv ? num(parseMap(src.row.limit_of_liability_vessel_amounts)[qv.id]) : null) ??
        num(q.limitOfLiabilityAmount)
    }
    if (q.quotationTypeCode === 'H') {
      let conds = await this.rows(
        `SELECT qc.amount, qc.vessel_amounts, qc.vessel_scope, qc.alternative_id, hc.text,
                hc.hull_clause_id
           FROM quotation_hull_conditions qc
           JOIN hull_clause_conditions hc ON hc.id = qc.hull_condition_id
          WHERE qc.quotation_id = ?`,
        [q.id]
      )
      if (printed) {
        // As the policy export: the clause's own conditions, the alternative's first
        conds = conds
          .filter((c) => !!printed.clauseId && c.hull_clause_id === printed.clauseId)
          .filter((c) => !c.alternative_id || c.alternative_id === printed.altId)
          .sort((a, b) => (b.alternative_id ? 1 : 0) - (a.alternative_id ? 1 : 0))
      }
      const pick = (re: RegExp): number | null => {
        for (const c of conds) {
          if (!re.test(String(c.text || ''))) continue
          const scope = parseScope(c.vessel_scope)
          if (qv && scope.length && !scope.includes(qv.id)) continue
          return num(qv ? parseMap(c.vessel_amounts)[qv.id] : null) ?? num(c.amount)
        }
        return null
      }
      out['Deductible'] = pick(/^\s*(<p>)?\s*Deductible of/i)
      out['AMD'] = pick(/^\s*(<p>)?\s*Additional Machinery Deductible/i)
      let ga = await this.rows(
        `SELECT qa.amount, qa.vessel_scope, qa.alternative_id,
                (SELECT GROUP_CONCAT(x.hull_clause_id) FROM hull_additional_condition_clauses x
                  WHERE x.additional_condition_id = h.id) AS clauses
           FROM quotation_hull_additional_conditions qa
           JOIN hull_additional_conditions h ON h.id = qa.hull_additional_condition_id
          WHERE qa.quotation_id = ? AND (h.id = ? OR h.title = 'GA clause')`,
        [q.id, GA_CONDITION_ID]
      )
      if (printed) {
        // Linked to other clauses only = not printed; the alternative's row first
        ga = ga
          .filter((r) => {
            const linked = String(r.clauses || '')
              .split(',')
              .filter(Boolean)
            return !linked.length || (!!printed.clauseId && linked.includes(printed.clauseId))
          })
          .filter((r) => !r.alternative_id || r.alternative_id === printed.altId)
          .sort((a, b) => (b.alternative_id ? 1 : 0) - (a.alternative_id ? 1 : 0))
      }
      const g = ga.find((r) => {
        const s = parseScope(r.vessel_scope)
        return !qv || !s.length || s.includes(qv.id)
      })
      out['General Average'] = g ? num(g.amount) : null
    }
    return out
  }

  /**
   * The figures a policy's vessel record takes from its cover (its quotation, or its own copy
   * of it). Record field name -> amount or text; `none` = the cover has no such figure. A name in
   * neither is not known from the cover (several alternatives, none chosen).
   */
  async recordFieldsFromQuotation(p: {
    quotationId: string
    vesselId: string
    altId?: string | null
    avOptionId?: string | null
    lolOptionId?: string | null
  }): Promise<{
    amounts: Record<string, number>
    texts: Record<string, string>
    ncb: number | null
    upcc: number | null
    none: string[]
    /** The NCB / UPCC is a fixed amount: it has no rate */
    fixedNcb: boolean
    fixedUpcc: boolean
    hasIv: boolean
    /** With IV: the H&M and IV parts of the premium charged, null = no IV */
    split: { main: number; iv: number } | null
  }> {
    const empty = {
      amounts: {},
      texts: {},
      ncb: null,
      upcc: null,
      none: [],
      fixedNcb: false,
      fixedUpcc: false,
      hasIv: false,
      split: null
    }
    const src = await this.loadSource(p.quotationId)
    if (!src) return empty
    if (src.q.quotationTypeCode !== 'H') return { ...empty, ...(await this.otherFields(src, p)) }
    const q = src.q
    const qv =
      src.vessels.find((v) => v.vesselId === p.vesselId) ||
      (src.vessels.length === 1 ? src.vessels[0] : null)
    // The clause the policy prints, as the export picks it: the alternative converted, else the
    // vessel's only alternative, else the quotation's clause (several, none chosen = unknown)
    const vesselAlts = src.hullAlts.filter((a) => !a.vesselScopeId || a.vesselScopeId === qv?.id)
    const hullAlt =
      (p.altId ? src.hullAlts.find((a) => a.id === p.altId) : undefined) ||
      (vesselAlts.length === 1 ? vesselAlts[0] : undefined)
    const clauseId =
      hullAlt?.hullClauseId || (vesselAlts.length > 1 ? null : q.hullClauseId) || null
    const vals = await this.quotedValues(src, qv, { clauseId, altId: hullAlt?.id || null })
    // The option the policy was converted from wins over the quotation's main figures
    const av = p.avOptionId ? src.avOptions.find((o) => o.id === p.avOptionId) : undefined
    const value = num(av?.amount) ?? num(hullAlt?.agreedValue)
    if (value != null) vals['H&M Value'] = value
    const hasIv = !!q.ivEnabled && (num(q.ivPremiumAmount) != null || num(vals['IV Value']) != null)
    if (!q.ivEnabled) vals['IV Value'] = null

    const amounts: Record<string, number> = {}
    for (const [k, v] of Object.entries(vals)) if (v != null && v > 0) amounts[k] = v
    const texts: Record<string, string> = {}
    if (clauseId) {
      const [c] = await this.rows('SELECT code FROM hull_clauses WHERE id = ?', [clauseId])
      const m = /^\s*(\d+)/.exec(String(c?.code || ''))
      if (m) texts['Coverage Code'] = m[1]
    }
    const r = this.quotedRates(src, qv)
    const alt: Altern | null = av
      ? { kind: 'av', id: av.id, label: '', premium: num(av.premiumAmount) }
      : hullAlt
        ? { kind: 'hull', id: hullAlt.id, label: '', premium: null }
        : null
    const yearly = hasIv ? this.quotedPremium(src, qv, alt) : null
    const split = yearly && {
      main: round2(yearly.main / src.annualFactor),
      iv: round2(yearly.iv / src.annualFactor)
    }
    const none = q.ivEnabled ? [] : ['IV Value']
    if (clauseId)
      none.push(...['Deductible', 'AMD', 'General Average'].filter((k) => amounts[k] == null))
    return {
      amounts,
      texts,
      ncb: r.ncb,
      upcc: r.upcc,
      none,
      fixedNcb: r.ncbAmount,
      fixedUpcc: r.upccAmount,
      hasIv,
      split
    }
  }

  /** P&I, FD&D and War: the limit and the clauses, or the sum insured and the rate, as printed */
  private async otherFields(
    src: SourceQuotation,
    p: { vesselId: string; altId?: string | null; lolOptionId?: string | null }
  ): Promise<{
    amounts: Record<string, number>
    texts: Record<string, string>
    ncb: number | null
    upcc: number | null
    none: string[]
    fixedNcb: boolean
    fixedUpcc: boolean
  }> {
    const q = src.q
    const none: string[] = []
    const qv =
      src.vessels.find((v) => v.vesselId === p.vesselId) ||
      (src.vessels.length === 1 ? src.vessels[0] : null)
    const vals = await this.quotedValues(src, qv)
    const amounts: Record<string, number> = {}
    const texts: Record<string, string> = {}
    if (q.quotationTypeCode === 'P') {
      // As the policy export: the option chosen, the alternative's own, then the vessel's
      const option = src.lolOptions.find((o) => o.id === p.lolOptionId)
      const alt = src.piAlts.find((a) => a.id === p.altId)
      const limit = num(option?.amount) ?? num(alt?.lolAmount) ?? num(vals['Limit of Liability'])
      if (limit != null && limit > 0) amounts['Limit of Liability'] = limit
      else none.push('Limit of Liability')
      const clauses = (
        await this.rows(
          `SELECT c.clause_number AS n, qc.alternative_id AS alt, qc.vessel_scope AS scope
             FROM quotation_clauses qc JOIN pi_clauses c ON c.id = qc.pi_clause_id
            WHERE qc.quotation_id = ?`,
          [q.id]
        )
      ).filter((c) => {
        const scope = parseScope(c.scope)
        return !qv || !scope.length || scope.includes(qv.id)
      })
      // Alternatives with their own clauses and none chosen: not known which are printed
      if (alt || !clauses.some((c) => c.alt)) {
        const risks = new Set(
          clauses.filter((c) => !c.alt || c.alt === alt?.id).map((c) => Number(c.n))
        )
        const list = [...risks].sort((a, b) => a - b)
        // Clauses the office has no name for are listed
        if (list.length) texts['Coverage Code'] = piCoverage(list) || `Cl. ${list.join('-')}`
        else none.push('Coverage Code')
      }
    }
    if (q.quotationTypeCode === 'W' && !q.warExcessEnabled) {
      const sum = num(vals['Sum Insured'])
      if (sum != null && sum > 0) amounts['Sum Insured'] = sum
      const rate = num(q.premiumRate)
      if (rate != null && rate > 0) texts['War Rate'] = `${rate}%`
    }
    const r = this.quotedRates(src, qv)
    return {
      amounts,
      texts,
      ncb: r.ncb,
      upcc: r.upcc,
      none,
      fixedNcb: r.ncbAmount,
      fixedUpcc: r.upccAmount
    }
  }

  // ── Preview ────────────────────────────────────────────────────────────────────────

  private async work(
    vesselId: string,
    typeId: string,
    choices: RenewalRequest['choices']
  ): Promise<VesselWork> {
    const [v] = await this.rows('SELECT id, name, imo_number FROM vessels WHERE id = ?', [vesselId])
    const plan: RenewalVesselPlan = {
      vesselId,
      name: v?.name || '',
      imo: v?.imo_number || null,
      source: 'blank',
      policyId: null,
      policyNumber: null,
      vdpId: null,
      endDate: null,
      sourceQuotationId: null,
      sourceQuotationRef: null,
      currency: null,
      existingRenewal: null,
      alternatives: [],
      altId: null,
      premium: null,
      premiumNote: null,
      payableDetected: false,
      differences: [],
      note: null
    }
    const w: VesselWork = {
      plan,
      src: null,
      srcQv: null,
      record: null,
      alts: [],
      main: null,
      iv: null,
      ncb: null,
      upcc: null
    }
    const record = await this.loadRecord(vesselId, typeId)
    w.record = record
    plan.vdpId = record?.vdpId || null
    plan.endDate = record?.end || null
    plan.currency = record?.currency || null

    // 1. A policy converted in the app
    let policyId: string | null = null
    if (record) {
      const [l] = await this.rows(
        `SELECT pd.id FROM vessel_dynamic_policies vdp
           JOIN policy_documents pd ON pd.id = vdp.policy_document_id AND pd.status = 'active'
          WHERE vdp.id = ?`,
        [record.vdpId]
      )
      policyId = l?.id || null
    }
    if (!policyId) policyId = await this.db.findActivePolicyDocForVessel(vesselId, typeId)
    const policy = policyId ? await this.db.getPolicyDocumentById(policyId) : null
    const choice = choices?.[vesselId] || {}

    if (policy && policy.quotationId) {
      const src = await this.loadSource(policyCoverId(policy))
      if (src) {
        w.src = src
        w.srcQv = this.matchQv(src, vesselId, plan.imo, plan.name)
        plan.source = 'policy'
        plan.policyId = policy.id
        plan.policyNumber = policy.policyNumber || null
        plan.endDate = (policy.expiryDate && String(policy.expiryDate).slice(0, 10)) || plan.endDate
        plan.currency = src.q.premiumCurrency || plan.currency
        w.alts = this.alternativesOf(src, w.srcQv)
        const stored = policy.selectedAlternativeId || policy.selectedLolOptionId
        const pick =
          w.alts.find((a) => a.id === choice.altId) || w.alts.find((a) => a.id === stored) || null
        const quoted = this.quotedPremium(src, w.srcQv, pick || w.alts[0] || null)
        const b = policy.premiumBreakdown
        // Pro-rata: the policy charged part of a year; the renewal is a full year
        const factor =
          policy.proRata && num(policy.perAnnumPremium) && num(policy.premiumAmount)
            ? Number(policy.perAnnumPremium) / Number(policy.premiumAmount)
            : src.annualFactor
        if (b) {
          const total = round2(b.technical * factor)
          w.iv = quoted.iv
          w.main = round2(total - quoted.iv)
          w.ncb = b.ncbPercent
          w.upcc = b.upccPercent
          if ((b.ncbPercent == null && b.ncbAmount) || (b.upccPercent == null && b.upccAmount))
            plan.premiumNote = 'NCB / UPCC was a fixed amount: set it by hand'
        } else {
          // Converted before policies kept their premium: the quotation's figures
          w.main = quoted.main
          w.iv = quoted.iv
          const r = this.quotedRates(src, w.srcQv)
          w.ncb = r.ncb
          w.upcc = r.upcc
          plan.premiumNote = 'Premium from the quotation (the policy holds only the payable)'
        }
        if (w.alts.length >= 2) {
          if (!pick) {
            // No choice stored: the alternative whose premium matches the policy's
            const target = w.main + (w.iv || 0)
            const guess = w.alts.find((a) => a.premium != null && near(a.premium, target))
            plan.altId = guess?.id || null
          } else plan.altId = pick.id
        }
      }
    }

    // 2. A filled-in record + its last quotation
    if (plan.source === 'blank' && record) {
      const qid = await this.lastQuotationFor(vesselId, typeId, plan.imo, plan.name)
      const src = qid ? await this.loadSource(qid) : null
      const charged =
        this.recAmount(record, 'H&M Premium') ??
        this.recAmount(record, 'Premium') ??
        this.recAmount(record, 'War Premium')
      const chargedIv = this.recAmount(record, 'IV Premium')
      // A policy shorter than a year with its yearly premium on the record: that is last year's
      // premium, and the IV premium goes up by the same rate
      // The premium before NCB / UPCC, when entered, is what the renewal starts from
      const before = record.beforeDiscount
      const yearly = before ?? record.annualPremium
      const recMain = yearly ?? charged
      const recIv =
        yearly && charged && chargedIv ? round2((chargedIv * yearly) / charged) : chargedIv
      const shortDays = yearly ? 0 : shortPeriodDays(record.start, record.end)
      const yearlyNote =
        yearly && charged && !near(yearly, charged)
          ? before
            ? `Last year ${money(charged)} was charged: the yearly premium before NCB / UPCC is ${money(before)}`
            : `Pro-rata last year: ${money(charged)} was charged, the full year is ${money(yearly)}`
          : null
      const shortNote =
        shortDays && charged
          ? `Last year’s policy ran ${shortDays} days: check that ${money(charged)} is the yearly premium`
          : null
      const rn = parseRecordRate(record.values['NCB']?.text ?? record.values['NCB']?.amount)
      const ru = parseRecordRate(record.values['UPCC']?.text ?? record.values['UPCC']?.amount)
      w.ncb = rn.pct
      w.upcc = ru.pct
      if (src) {
        w.src = src
        w.srcQv = this.matchQv(src, vesselId, plan.imo, plan.name)
        plan.source = 'record'
        plan.currency = plan.currency || src.q.premiumCurrency || null
        w.alts = this.alternativesOf(src, w.srcQv)
        let pick = w.alts.find((a) => a.id === choice.altId) || null
        if (!pick && w.alts.length >= 2 && recMain != null) {
          const qr = this.quotedRates(src, w.srcQv)
          pick =
            w.alts.find((a) => a.premium != null && near(a.premium, recMain + (recIv || 0))) ||
            w.alts.find(
              (a) =>
                a.premium != null &&
                near(
                  premiumBreakdown(a.premium, this.rateSource(qr.ncb, qr.upcc)).payable,
                  recMain + (recIv || 0)
                )
            ) ||
            null
        }
        plan.altId = w.alts.length >= 2 ? pick?.id || null : null
        const quoted = this.quotedPremium(src, w.srcQv, pick || w.alts[0] || null)
        const qr = this.quotedRates(src, w.srcQv)
        // Pro-rata last year: the record holds the part-year charge; the renewal is a full year
        let rMain = recMain
        let rIv = recIv
        // (only when it is nearer the part-year charge than the annual figure: a different annual
        // premium is not doubled)
        const quotedCharge = src.annualFactor ? quoted.main / src.annualFactor : quoted.main
        if (yearlyNote) plan.premiumNote = yearlyNote
        else if (
          src.annualFactor !== 1 &&
          !yearly &&
          rMain != null &&
          !near(rMain, quoted.main) &&
          Math.abs(rMain - quotedCharge) < Math.abs(rMain - quoted.main)
        ) {
          rMain = round2(rMain * src.annualFactor)
          rIv = rIv != null ? round2(rIv * src.annualFactor) : null
          plan.premiumNote = `Pro-rata last year: the record’s ${money(recMain)} is for part of the year, the full year is ${money(rMain)}`
        }
        w.iv = rIv ?? quoted.iv
        if (rMain == null) {
          w.main = quoted.main
          plan.premiumNote = 'The record has no premium: the quotation’s is used'
        } else if (near(rMain, quoted.main)) {
          w.main = rMain
        } else {
          // The record may hold the payable (after NCB / UPCC), not the premium before them
          const payableOf = (n: number | null, u: number | null): number =>
            premiumBreakdown(quoted.main, this.rateSource(n, u)).payable
          const looksPayable =
            !before &&
            (w.ncb != null || w.upcc != null || qr.ncb != null || qr.upcc != null) &&
            (near(rMain, payableOf(w.ncb, w.upcc)) || near(rMain, payableOf(qr.ncb, qr.upcc)))
          if (looksPayable && !choice.recordPremiumAsIs) {
            plan.payableDetected = true
            w.main = quoted.main
            plan.premiumNote = `The record’s ${money(rMain)} is the payable: the premium before discounts is the quoted ${money(quoted.main)}`
          } else {
            if (looksPayable) plan.payableDetected = true
            w.main = rMain
            plan.premiumNote = plan.premiumNote || shortNote
          }
        }
        // Record and quotation disagree: the record wins, the user sees where
        const diffs: RenewalDifference[] = []
        if (rMain != null && !near(rMain, quoted.main) && !plan.payableDetected)
          diffs.push({ label: 'Premium', record: money(rMain), quotation: money(quoted.main) })
        const pctText = (n: number | null): string => (n == null ? 'none' : `${n}%`)
        if ((w.ncb ?? 0) !== (qr.ncb ?? 0))
          diffs.push({ label: 'NCB', record: pctText(w.ncb), quotation: pctText(qr.ncb) })
        if ((w.upcc ?? 0) !== (qr.upcc ?? 0))
          diffs.push({ label: 'UPCC', record: pctText(w.upcc), quotation: pctText(qr.upcc) })
        if (rn.bad)
          diffs.push({
            label: 'NCB',
            record: String(record.values['NCB']?.text),
            quotation: 'not a rate: left empty'
          })
        if (ru.bad)
          diffs.push({
            label: 'UPCC',
            record: String(record.values['UPCC']?.text),
            quotation: 'not a rate: left empty'
          })
        const qv = await this.quotedValues(src, w.srcQv)
        for (const label of [
          'H&M Value',
          'IV Value',
          'Deductible',
          'AMD',
          'General Average',
          'Limit of Liability',
          'Sum Insured'
        ]) {
          const r = this.recAmount(record, label)
          if (r == null || !(label in qv)) continue
          const quotedV = qv[label]
          if (quotedV == null || !near(r, quotedV))
            diffs.push({ label, record: money(r), quotation: money(quotedV) })
        }
        if (src.q.quotationTypeCode === 'W') {
          const rr = parseWarRate(
            record.values['War Rate']?.text ?? record.values['War Rate']?.amount
          )
          const qrate = num(src.q.premiumRate)
          if (rr != null && (qrate == null || Math.abs(rr - qrate) > 1e-9))
            diffs.push({
              label: 'War rate',
              record: `${rr}%`,
              quotation: qrate == null ? '-' : `${qrate}%`
            })
        }
        plan.differences = diffs
      } else {
        // A record and no quotation to start from: the vessel comes in with the record's figures
        w.main = recMain
        w.iv = recIv
        plan.premiumNote = yearlyNote || shortNote
        plan.note = 'No recent quotation of this cover: only the vessel and the record’s figures'
      }
    }

    if (w.src) {
      // The quotation the client received, also when the policy has its own cover
      plan.sourceQuotationId = w.src.q.policyCover && policy ? policy.quotationId : w.src.q.id
      plan.sourceQuotationRef = w.src.q.referenceNumber || null
    }
    if (plan.source === 'blank' && !record)
      plan.note = plan.note || 'Nothing on record for this cover'
    plan.alternatives = w.alts.map((a) => ({ id: a.id, label: a.label, premium: a.premium }))
    if (w.main != null) {
      const total = round2(w.main + (w.iv || 0))
      plan.premium = {
        technical: total,
        ncbPercent: w.ncb,
        upccPercent: w.upcc,
        payable: premiumBreakdown(total, this.rateSource(w.ncb, w.upcc)).payable
      }
    }
    plan.existingRenewal = await this.existingRenewal(
      vesselId,
      typeId,
      plan.vdpId,
      plan.policyId,
      plan.endDate,
      plan.sourceQuotationId
    )
    return w
  }

  private async candidates(req: RenewalRequest): Promise<string[]> {
    const ids: string[] = [req.clickedVesselId]
    const add = (id: string | null | undefined): void => {
      if (id && !ids.includes(id)) ids.push(id)
    }
    for (const id of req.vesselIds || []) add(id)
    const [v] = await this.rows('SELECT fleet_id FROM vessels WHERE id = ?', [req.clickedVesselId])
    if (v?.fleet_id) {
      const fleet = await this.rows(
        'SELECT id FROM vessels WHERE fleet_id = ? AND is_active = TRUE ORDER BY name',
        [v.fleet_id]
      )
      for (const f of fleet) add(f.id)
    }
    return ids
  }

  private async buildWork(
    req: RenewalRequest,
    vesselIds: string[]
  ): Promise<{ works: VesselWork[]; typeCode: string }> {
    this.srcCache.clear()
    const [t] = await this.rows('SELECT id, code FROM policy_types WHERE id = ?', [
      req.policyTypeId
    ])
    if (!t) throw new Error('Unknown cover type')
    const works: VesselWork[] = []
    for (const id of vesselIds) works.push(await this.work(id, t.id, req.choices))
    return { works, typeCode: t.code }
  }

  async preview(req: RenewalRequest): Promise<RenewalPlan> {
    const ids = await this.candidates(req)
    const { works } = await this.buildWork(req, ids)
    // The clicked vessel's quotation brings its other vessels along as candidates
    const clicked = works[0]
    const more = (clicked?.src?.vessels || [])
      .map((x) => x.vesselId)
      .filter((id): id is string => !!id && !ids.includes(id))
    for (const id of more) works.push(await this.work(id, req.policyTypeId, req.choices))
    const ticked = new Set(req.vesselIds?.length ? req.vesselIds : [req.clickedVesselId])
    return {
      candidates: works.map((w) => w.plan),
      ...this.checks(works.filter((w) => ticked.has(w.plan.vesselId)))
    }
  }

  /** Blockers / warnings / period of the ticked vessels */
  private checks(works: VesselWork[]): {
    warnings: string[]
    blockers: string[]
    periodText: string
  } {
    const warnings: string[] = []
    const blockers: string[] = []
    const currencies = [...new Set(works.map((w) => w.plan.currency).filter(Boolean))]
    if (currencies.length > 1)
      blockers.push(
        `The vessels are insured in different currencies (${currencies.join(', ')}): renew them separately.`
      )
    const base = works.find((w) => w.src)
    const sources = [...new Map(works.filter((w) => w.src).map((w) => [w.src!.q.id, w])).values()]
    if (base && sources.length > 1) {
      const b = base.src!.row
      const fields: [string, string][] = [
        ['validity_days', 'validity'],
        ['num_instalments', 'instalments'],
        ['sanctions_clause_version', 'sanctions clause'],
        ['premium_rate', 'war rate'],
        ['trading_warranty_intro', 'trading warranty'],
        ['limit_of_liability_text', 'limit of liability wording']
      ]
      for (const s of sources) {
        if (s.src!.q.id === base.src!.q.id) continue
        const r = s.src!.row
        const diff = fields
          .filter(([c]) => String(r[c] ?? '') !== String(b[c] ?? ''))
          .map(([, l]) => l)
        if (diff.length)
          warnings.push(
            `${s.src!.q.referenceNumber} (${s.plan.name}) has a different ${diff.join(', ')}: the renewal keeps those of ${base.src!.q.referenceNumber}.`
          )
      }
    }
    // A vessel from another quotation with another hull clause keeps its own clause
    if (base) {
      const baseClause = base.src!.q.hullClauseId || null
      for (const w of works) {
        if (!w.src || w.src.q.id === base.src!.q.id || w.src.q.quotationTypeCode !== 'H') continue
        const shared = w.src.hullAlts.filter((a) => !a.vesselScopeId)
        const clause =
          (shared.length === 1 ? shared[0].hullClauseId : null) || w.src.q.hullClauseId || null
        if (clause && baseClause && clause !== baseClause)
          warnings.push(
            `${w.plan.name} has another hull clause than ${base.src!.q.referenceNumber}: it keeps its own.`
          )
      }
    }
    // One quotation, different alternatives taken: both stay, to be settled in the renewal
    const takenBySource = new Map<string, Set<string>>()
    for (const w of works)
      if (w.src && w.plan.altId && w.alts.find((a) => a.id === w.plan.altId)?.kind === 'hull')
        takenBySource.set(
          w.src.q.id,
          (takenBySource.get(w.src.q.id) || new Set()).add(w.plan.altId)
        )
    for (const [qid, set] of takenBySource)
      if (set.size > 1) {
        const ref = works.find((w) => w.src?.q.id === qid)?.src?.q.referenceNumber
        warnings.push(
          `The vessels of ${ref} took different hull alternatives: both stay in the renewal.`
        )
      }
    for (const w of works)
      if (w.plan.alternatives.length >= 2 && !w.plan.altId)
        blockers.push(`Choose the alternative ${w.plan.name} took last year.`)
    const ends = [...new Set(works.map((w) => w.plan.endDate || ''))]
    let periodText: string
    if (ends.length <= 1) periodText = renewalPeriodText(ends[0] || null)
    else
      periodText = works
        .map((w) => `${w.plan.name}: ${renewalPeriodText(w.plan.endDate || null)}`)
        .join('; ')
    return { warnings, blockers, periodText }
  }

  // ── Create ─────────────────────────────────────────────────────────────────────────

  async create(req: RenewalRequest, createdBy: string): Promise<string> {
    const ticked = [...new Set(req.vesselIds?.length ? req.vesselIds : [req.clickedVesselId])]
    const { works } = await this.buildWork(req, ticked)
    const { blockers, periodText } = this.checks(works)
    if (blockers.length) throw new Error(blockers.join(' '))
    const [t] = await this.rows('SELECT id, code FROM policy_types WHERE id = ?', [
      req.policyTypeId
    ])
    const base =
      works.find((w) => w.plan.vesselId === req.clickedVesselId && w.src) ||
      works.find((w) => w.src) ||
      null

    let newId: string
    if (!base) {
      newId = await this.createBlank(works, t.id, createdBy, periodText)
    } else {
      newId = uuidv4()
      const fk = await this.db.fkOff()
      try {
        await this.cloneBase(fk, base, newId, createdBy, periodText, works)
        const qvMap = await this.pruneAndFlatten(fk, base.src!, newId, works)
        // Vessels from other quotations, then vessels with no quotation at all
        for (const w of works) {
          if (qvMap.has(w.plan.vesselId)) continue
          if (w.src) qvMap.set(w.plan.vesselId, await this.mergeVessel(fk, newId, w))
          else qvMap.set(w.plan.vesselId, await this.addPlainVessel(fk, newId, w.plan.vesselId))
        }
        await this.applyValues(fk, newId, works, qvMap, req.clickedVesselId)
        await this.finishVessels(fk, newId)
      } catch (e) {
        await fk.done()
        try {
          await this.db.purgeQuotationRows(newId)
        } catch {
          /* best effort */
        }
        throw e
      }
      await fk.done()
    }
    try {
      await this.rebuildAssureds(newId)
      const clicked = works.find((w) => w.plan.vesselId === req.clickedVesselId) || works[0]
      await this.takeCustomer(newId, clicked?.plan.vdpId)
      await this.db.refreshPremiumIncrease(newId)
    } catch (e) {
      // No half-built renewal left behind
      await this.db.purgeQuotationRows(newId).catch(() => undefined)
      throw e
    }
    return newId
  }

  private async cloneBase(
    fk: Exec,
    base: VesselWork,
    newId: string,
    createdBy: string,
    periodText: string,
    works: VesselWork[]
  ): Promise<void> {
    const src = base.src!
    const skip = new Set([
      'period_text',
      'is_renewal',
      'outstanding_premium_enabled',
      'is_pro_rata',
      'annual_premium_amount',
      'pro_rata_months',
      'previous_premium_amount',
      'previous_iv_premium_amount'
    ])
    const cols = QUOTATION_CONTENT_COLS.filter((c) => !skip.has(c))
    const policyWork = works.find((w) => w.plan.policyId)
    await fk.execute(
      `INSERT INTO quotations (
          id, reference_number, quotation_date, status, title, period_text, is_renewal,
          revision_number, revision_group_id, is_locked, export_snapshot, created_by, workflow_step_id,
          renewed_from_policy_id, renewed_from_policy_number, outstanding_premium_enabled,
          is_pro_rata, annual_premium_amount, pro_rata_months,
          ${cols.join(', ')}
        )
        SELECT ?, ?, ?, 'draft', NULL, ?, TRUE,
          0, ?, FALSE, NULL, ?, ?,
          ?, ?, TRUE,
          FALSE, NULL, NULL,
          ${cols.join(', ')}
        FROM quotations WHERE id = ?`,
      [
        newId,
        await this.db.nextDraftRef(src.q.quotationTypeCode),
        localTodayISO(),
        periodText,
        newId,
        createdBy,
        await this.db.initialWorkflowStepId(),
        policyWork?.plan.policyId || null,
        policyWork?.plan.policyNumber || null,
        src.q.id
      ]
    )
    // The copy runs on the pool; a failure is caught by create() which purges
    const map = await this.db.cloneQuotationJunctions(src.q.id, newId)
    this.cloneMap = map
  }

  private cloneMap: Record<string, string> = {}

  /** Keep only the ticked vessels of the base quotation and settle its alternatives on the
   *  ones they took. Returns vesselId -> new quotation_vessels id. */
  private async pruneAndFlatten(
    fk: Exec,
    src: SourceQuotation,
    newId: string,
    works: VesselWork[]
  ): Promise<Map<string, string>> {
    const map = this.cloneMap
    const fromBase = works.filter((w) => w.src?.q.id === src.q.id && w.srcQv)
    const keep = new Map<string, string>() // vesselId -> new qv id
    for (const w of fromBase) {
      const nq = map[w.srcQv!.id]
      if (nq && ![...keep.values()].includes(nq)) keep.set(w.plan.vesselId, nq)
    }
    const [allRows] = await fk.query('SELECT id FROM quotation_vessels WHERE quotation_id = ?', [
      newId
    ])
    const all = (allRows as RowDataPacket[]).map((r) => String(r.id))
    const kept = new Set(keep.values())
    // A vessel typed in by hand last year: linked to the registry from now on
    for (const [vesselId, nq] of keep)
      await fk.execute(
        'UPDATE quotation_vessels SET vessel_id = ? WHERE id = ? AND vessel_id IS NULL',
        [vesselId, nq]
      )
    const removed = all.filter((id) => !kept.has(id))
    if (removed.length) await this.removeVessels(fk, newId, removed, [...kept])

    // P&I alternatives -> each vessel's own terms (items of an alternative scoped to the
    // vessels that took it); the alternatives go
    const piChoice = new Map<string, string[]>() // new alt id -> new qv ids
    const hullChoice = new Map<string, string[]>()
    let lolOrAv = false
    for (const w of fromBase) {
      const nq = keep.get(w.plan.vesselId)
      if (!nq) continue
      const a = w.alts.find((x) => x.id === w.plan.altId)
      const kind = a?.kind || (src.piAlts.length === 1 ? 'pi' : null)
      const oldAlt = a?.id || (src.piAlts.length === 1 ? src.piAlts[0].id : null)
      if (!kind || !oldAlt) continue
      const newAlt = map[oldAlt] || oldAlt
      if (kind === 'pi') piChoice.set(newAlt, [...(piChoice.get(newAlt) || []), nq])
      if (kind === 'hull') hullChoice.set(newAlt, [...(hullChoice.get(newAlt) || []), nq])
      if (kind === 'lol' || kind === 'av') lolOrAv = true
    }
    const [piRows] = await fk.query(
      'SELECT id FROM quotation_pi_alternatives WHERE quotation_id = ?',
      [newId]
    )
    const piIds = (piRows as RowDataPacket[]).map((r) => String(r.id))
    if (piIds.length) {
      for (const { table, alt } of ITEM_TABLES) {
        if (!alt) continue
        const [rows] = await fk.query(
          `SELECT id, vessel_scope, alternative_id FROM ${table} WHERE quotation_id = ? AND alternative_id IN (?)`,
          [newId, piIds]
        )
        for (const r of rows as RowDataPacket[]) {
          const takers = piChoice.get(String(r.alternative_id)) || []
          const scope = parseScope(r.vessel_scope)
          const next = scope.length ? scope.filter((s) => takers.includes(s)) : takers
          if (!next.length) {
            await fk.execute(`DELETE FROM ${table} WHERE id = ?`, [r.id])
            continue
          }
          await fk.execute(
            `UPDATE ${table} SET alternative_id = NULL, vessel_scope = ? WHERE id = ?`,
            [next.length === kept.size ? null : JSON.stringify(next), r.id]
          )
        }
      }
      await fk.query('DELETE FROM quotation_pi_alt_vessel_premiums WHERE alternative_id IN (?)', [
        piIds
      ])
      await fk.execute('DELETE FROM quotation_pi_alternatives WHERE quotation_id = ?', [newId])
    }
    // Hull alternatives to choose from (2+ shared ones): the unchosen ones go with their
    // items; the chosen one stays as the clause container (its items stay on it)
    const [haRows] = await fk.query(
      'SELECT id, hull_clause_id FROM quotation_hull_alternatives WHERE quotation_id = ? AND vessel_scope_id IS NULL',
      [newId]
    )
    const shared = haRows as RowDataPacket[]
    if (shared.length >= 2 && hullChoice.size) {
      const drop = shared.filter((a) => !hullChoice.has(String(a.id))).map((a) => String(a.id))
      if (drop.length) await this.dropAlternatives(fk, newId, drop)
      if (hullChoice.size === 1) {
        const chosen = shared.find((a) => hullChoice.has(String(a.id)))
        if (chosen?.hull_clause_id)
          await fk.execute('UPDATE quotations SET hull_clause_id = ? WHERE id = ?', [
            chosen.hull_clause_id,
            newId
          ])
      }
    }
    if (lolOrAv) {
      await fk.execute('DELETE FROM quotation_lol_options WHERE quotation_id = ?', [newId])
      await fk.execute('DELETE FROM quotation_agreed_value_options WHERE quotation_id = ?', [newId])
    }
    return keep
  }

  private async dropAlternatives(fk: Exec, newId: string, altIds: string[]): Promise<void> {
    for (const { table, alt } of ITEM_TABLES)
      if (alt)
        await fk.query(`DELETE FROM ${table} WHERE quotation_id = ? AND alternative_id IN (?)`, [
          newId,
          altIds
        ])
    await fk.query('DELETE FROM quotation_hull_alt_vessel_premiums WHERE alternative_id IN (?)', [
      altIds
    ])
    await fk.query('DELETE FROM quotation_hull_alternatives WHERE id IN (?)', [altIds])
  }

  /** Take vessels out of a quotation: their rows, per-vessel figures and scopes (an item
   *  only they had goes; an empty scope would mean every vessel) */
  private async removeVessels(
    fk: Exec,
    newId: string,
    removed: string[],
    kept: string[]
  ): Promise<void> {
    const [perVessel] = await fk.query(
      'SELECT id FROM quotation_hull_alternatives WHERE quotation_id = ? AND vessel_scope_id IN (?)',
      [newId, removed]
    )
    const pvAlts = (perVessel as RowDataPacket[]).map((r) => String(r.id))
    if (pvAlts.length) await this.dropAlternatives(fk, newId, pvAlts)
    await fk.query(
      'DELETE FROM quotation_hull_alt_vessel_premiums WHERE quotation_vessel_id IN (?)',
      [removed]
    )
    await fk.query(
      'DELETE FROM quotation_pi_alt_vessel_premiums WHERE quotation_vessel_id IN (?)',
      [removed]
    )
    for (const { table } of ITEM_TABLES) {
      const maps = AMOUNT_MAP[table] || []
      const [rows] = await fk.query(
        `SELECT id, vessel_scope${maps.map((m) => `, ${m.map}`).join('')} FROM ${table} WHERE quotation_id = ?`,
        [newId]
      )
      for (const r of rows as RowDataPacket[]) {
        const scope = parseScope(r.vessel_scope)
        const sets: string[] = []
        const vals: Val[] = []
        if (scope.length) {
          const next = scope.filter((s) => !removed.includes(s))
          if (!next.length) {
            await fk.execute(`DELETE FROM ${table} WHERE id = ?`, [r.id])
            continue
          }
          if (next.length !== scope.length) {
            sets.push('vessel_scope = ?')
            vals.push(next.length === kept.length ? null : JSON.stringify(next))
          }
        }
        for (const m of maps) {
          const obj = parseMap(r[m.map])
          if (!Object.keys(obj).some((k) => removed.includes(k))) continue
          for (const k of removed) delete obj[k]
          sets.push(`${m.map} = ?`)
          vals.push(Object.keys(obj).length ? JSON.stringify(obj) : null)
        }
        if (sets.length)
          await fk.execute(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, [...vals, r.id])
      }
    }
    const [qr] = await fk.query(
      'SELECT limit_of_liability_vessel_amounts AS m FROM quotations WHERE id = ?',
      [newId]
    )
    const lol = parseMap((qr as RowDataPacket[])[0]?.m)
    if (Object.keys(lol).some((k) => removed.includes(k))) {
      for (const k of removed) delete lol[k]
      await fk.execute('UPDATE quotations SET limit_of_liability_vessel_amounts = ? WHERE id = ?', [
        Object.keys(lol).length ? JSON.stringify(lol) : null,
        newId
      ])
    }
    await fk.query('DELETE FROM quotation_vessels WHERE id IN (?)', [removed])
  }

  /** The vessel row columns copied from another quotation (identity and renewal columns are
   *  set here) */
  private async copyVesselRow(fk: Exec, newId: string, srcQvId: string): Promise<string> {
    const [cols] = await fk.query('SHOW COLUMNS FROM quotation_vessels')
    const names = (cols as RowDataPacket[])
      .map((c) => String(c.Field))
      .filter((c) => !['id', 'quotation_id', 'order_index', 'vessel_label'].includes(c))
    const [mx] = await fk.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM quotation_vessels WHERE quotation_id = ?',
      [newId]
    )
    const order = Number((mx as RowDataPacket[])[0]?.n) || 0
    const id = uuidv4()
    await fk.execute(
      `INSERT INTO quotation_vessels (id, quotation_id, order_index, vessel_label, ${names.join(', ')})
       SELECT ?, ?, ?, ?, ${names.join(', ')} FROM quotation_vessels WHERE id = ?`,
      [id, newId, order, `V${order + 1}`, srcQvId]
    )
    return id
  }

  private async addPlainVessel(fk: Exec, newId: string, vesselId: string): Promise<string> {
    const [mx] = await fk.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM quotation_vessels WHERE quotation_id = ?',
      [newId]
    )
    const order = Number((mx as RowDataPacket[])[0]?.n) || 0
    const id = uuidv4()
    await fk.execute(
      'INSERT INTO quotation_vessels (id, quotation_id, vessel_id, vessel_label, order_index) VALUES (?, ?, ?, ?, ?)',
      [id, newId, vesselId, `V${order + 1}`, order]
    )
    // Only the new vessel's own items apply to it: none yet. Unscoped items stay shared.
    return id
  }

  /** Bring a vessel from another quotation in with its own terms: an item it shares with the
   *  renewal widens to it, an item only it had is scoped to it, and an item the renewal has
   *  for all its vessels but this one did not have is scoped to the others. */
  private async mergeVessel(fk: Exec, newId: string, w: VesselWork): Promise<string> {
    const src = w.src!
    const srcQv = w.srcQv
    const [before] = await fk.query('SELECT id FROM quotation_vessels WHERE quotation_id = ?', [
      newId
    ])
    const existing = (before as RowDataPacket[]).map((r) => String(r.id))
    const nq = srcQv
      ? await this.copyVesselRow(fk, newId, srcQv.id)
      : await this.addPlainVessel(fk, newId, w.plan.vesselId)
    await fk.execute('UPDATE quotation_vessels SET vessel_id = ? WHERE id = ?', [
      w.plan.vesselId,
      nq
    ])

    // Which source alternatives apply to this vessel, and where they land in the renewal
    const chosen = w.alts.find((a) => a.id === w.plan.altId) || null
    const srcShared = src.hullAlts.filter((a) => !a.vesselScopeId)
    const srcContainer =
      chosen?.kind === 'hull' ? chosen.id : srcShared.length === 1 ? srcShared[0].id : null
    const srcPi =
      chosen?.kind === 'pi' ? chosen.id : src.piAlts.length === 1 ? src.piAlts[0].id : null
    const srcOwn = srcQv ? src.hullAlts.find((a) => a.vesselScopeId === srcQv.id) || null : null
    const [tAlts] = await fk.query(
      'SELECT id, hull_clause_id, vessel_scope_id FROM quotation_hull_alternatives WHERE quotation_id = ?',
      [newId]
    )
    const tShared = (tAlts as RowDataPacket[]).filter((a) => !a.vessel_scope_id)
    const srcClause = srcContainer
      ? src.hullAlts.find((a) => a.id === srcContainer)?.hullClauseId || src.q.hullClauseId
      : src.q.hullClauseId
    let tContainer: string | null =
      (tShared.find((a) => a.hull_clause_id === srcClause) || tShared[0])?.id || null
    const altMap = new Map<string, string | null>()
    if (srcPi) altMap.set(srcPi, null)
    // Its own clause wording (or a clause other than the renewal's): a per-vessel clause
    const newPerVesselAlt = async (
      from: QuotationHullAlternative | null,
      clauseId: string | null
    ): Promise<string> => {
      const id = uuidv4()
      const [mx] = await fk.query(
        'SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM quotation_hull_alternatives WHERE quotation_id = ?',
        [newId]
      )
      await fk.execute(
        `INSERT INTO quotation_hull_alternatives (id, quotation_id, hull_clause_id, label, premium_amount, order_index, vessel_scope_id, agreed_value, agreed_value_currency, include_in_shared)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          newId,
          from?.hullClauseId || clauseId,
          from?.label || null,
          from?.premiumAmount ?? null,
          Number((mx as RowDataPacket[])[0]?.n) || 0,
          nq,
          from?.agreedValue ?? null,
          from?.agreedValueCurrency || null,
          from ? (from.includeInShared === false ? 0 : 1) : 0
        ]
      )
      return id
    }
    if (srcOwn) altMap.set(srcOwn.id, await newPerVesselAlt(srcOwn, null))
    if (srcContainer) {
      const tClause = tShared.find((a) => a.id === tContainer)?.hull_clause_id || null
      if (tContainer && tClause && srcClause && tClause !== srcClause && !srcOwn) {
        // Another clause than the renewal's: the vessel gets it as its own clause
        altMap.set(srcContainer, await newPerVesselAlt(null, srcClause))
        w.plan.note =
          (w.plan.note ? w.plan.note + ' ' : '') +
          'Its hull clause differs from the renewal’s: given as its own clause.'
      } else altMap.set(srcContainer, tContainer)
    }
    if (!tContainer && srcContainer && !altMap.get(srcContainer)) tContainer = null

    for (const { table, alt } of ITEM_TABLES) {
      const [srcRowsRaw] = await fk.query(`SELECT * FROM ${table} WHERE quotation_id = ?`, [
        src.q.id
      ])
      const [tRowsRaw] = await fk.query(`SELECT * FROM ${table} WHERE quotation_id = ?`, [newId])
      const srcRows = srcRowsRaw as RowDataPacket[]
      const tRows = tRowsRaw as RowDataPacket[]
      const maps = AMOUNT_MAP[table] || []
      const keyCols = (r: RowDataPacket): string[] =>
        Object.keys(r).filter(
          (c) => !NON_KEY_COLS.has(c) && !maps.some((m) => m.amount === c || m.map === c)
        )
      const keyOf = (r: RowDataPacket, landAlt: string | null): string =>
        JSON.stringify([landAlt, ...keyCols(r).map((c) => (r[c] == null ? null : String(r[c])))])
      const applies = (r: RowDataPacket): { ok: boolean; land: string | null } => {
        const scope = parseScope(r.vessel_scope)
        if (srcQv && scope.length && !scope.includes(srcQv.id)) return { ok: false, land: null }
        if (!alt || !r.alternative_id) return { ok: true, land: null }
        const a = String(r.alternative_id)
        if (!altMap.has(a)) return { ok: false, land: null }
        return { ok: true, land: altMap.get(a) ?? null }
      }
      const tIndex = new Map<string, RowDataPacket>()
      for (const r of tRows)
        tIndex.set(keyOf(r, r.alternative_id ? String(r.alternative_id) : null), r)
      const matched = new Set<string>()
      let order = tRows.reduce((m, r) => Math.max(m, (Number(r.order_index) || 0) + 1), 0)
      for (const r of srcRows) {
        const a = applies(r)
        if (!a.ok) continue
        const k = keyOf(r, a.land)
        const t = tIndex.get(k)
        const eff = (
          row: RowDataPacket,
          m: { amount: string; map: string },
          qvId: string | null
        ): unknown => (qvId ? parseMap(row[m.map])[qvId] : undefined) ?? row[m.amount]
        if (t && !matched.has(String(t.id))) {
          matched.add(String(t.id))
          const sets: string[] = []
          const vals: Val[] = []
          const scope = parseScope(t.vessel_scope)
          if (scope.length && !scope.includes(nq)) {
            sets.push('vessel_scope = ?')
            vals.push(JSON.stringify([...scope, nq]))
          }
          for (const m of maps) {
            const mine = num(eff(r, m, srcQv?.id || null))
            const theirs = num(t[m.amount])
            if (mine != null && (theirs == null || Math.abs(mine - theirs) > 0.001)) {
              const obj = parseMap(t[m.map])
              obj[nq] = mine
              sets.push(`${m.map} = ?`)
              vals.push(JSON.stringify(obj))
            }
          }
          if (sets.length)
            await fk.execute(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, [...vals, t.id])
          continue
        }
        // Only this vessel had it: a copy scoped to it
        const cols = Object.keys(r).filter(
          (c) => c !== 'id' && c !== 'created_at' && c !== 'updated_at'
        )
        const vals = cols.map((c) => {
          if (c === 'quotation_id') return newId
          if (c === 'vessel_scope') return JSON.stringify([nq])
          if (c === 'alternative_id') return a.land
          if (c === 'order_index') return order++
          const m = maps.find((x) => x.map === c)
          if (m) return null
          const ma = maps.find((x) => x.amount === c)
          if (ma) return eff(r, ma, srcQv?.id || null) ?? null
          return r[c]
        })
        const id = uuidv4()
        await fk.execute(
          `INSERT INTO ${table} (id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`,
          [id, ...vals]
        )
      }
      // The renewal's items for every vessel that this vessel did not have: scoped to the others
      for (const t of tRows) {
        if (matched.has(String(t.id))) continue
        if (parseScope(t.vessel_scope).length) continue
        if (alt && t.alternative_id) {
          // Items of a per-vessel clause belong to that vessel already
          const own = (tAlts as RowDataPacket[]).find((x) => x.id === t.alternative_id)
          if (own?.vessel_scope_id) continue
        }
        await fk.execute(`UPDATE ${table} SET vessel_scope = ? WHERE id = ?`, [
          JSON.stringify(existing),
          t.id
        ])
      }
    }
    return nq
  }

  /** Premiums, discounts and the record's figures on each vessel; quotation totals */
  private async applyValues(
    fk: Exec,
    newId: string,
    works: VesselWork[],
    qvMap: Map<string, string>,
    clickedVesselId: string
  ): Promise<void> {
    const [qr] = await fk.query('SELECT * FROM quotations WHERE id = ?', [newId])
    const q = (qr as RowDataPacket[])[0]
    const code = String(works[0]?.src?.q.quotationTypeCode || '')
    const [vrows] = await fk.query('SELECT id FROM quotation_vessels WHERE quotation_id = ?', [
      newId
    ])
    const single = (vrows as RowDataPacket[]).length <= 1
    const baseWork = works.find((w) => w.plan.vesselId === clickedVesselId) || works[0]

    // Discounts: the quotation's rate = the clicked vessel's (else the first one's); a vessel
    // with another rate gets its own, one with none is left out
    const ncbRate = baseWork.ncb ?? works.find((w) => w.ncb != null)?.ncb ?? null
    const upccRate = baseWork.upcc ?? works.find((w) => w.upcc != null)?.upcc ?? null
    await fk.execute(
      `UPDATE quotations SET ncb_enabled = ?, ncb_discount_type = 'percentage', ncb_discount_percent = ?,
              cpc_enabled = ?, cpc_discount_type = 'percentage', cpc_discount_percent = ?
        WHERE id = ?`,
      [ncbRate != null ? 1 : 0, ncbRate, upccRate != null ? 1 : 0, upccRate, newId]
    )

    let totalMain = 0
    let totalIv = 0
    let anyIv = false
    const lolByVessel: Record<string, number> = {}
    let warRate: number | null = null
    for (const w of works) {
      const nq = qvMap.get(w.plan.vesselId)
      if (!nq) continue
      const rec = w.record
      const sets: string[] = []
      const vals: Val[] = []
      const set = (c: string, v: Val): void => {
        sets.push(`${c} = ?`)
        vals.push(v)
      }
      const chosen = w.alts.find((a) => a.id === w.plan.altId) || null
      // From the alternative taken: its limit / agreed value
      if (chosen?.kind === 'pi') {
        const a = w.src!.piAlts.find((x) => x.id === chosen.id)
        if (num(a?.lolAmount)) lolByVessel[nq] = Number(a!.lolAmount)
      }
      if (chosen?.kind === 'lol') {
        const o = w.src!.lolOptions.find((x) => x.id === chosen.id)
        if (num(o?.amount)) lolByVessel[nq] = Number(o!.amount)
      }
      if (chosen?.kind === 'av') {
        const o = w.src!.avOptions.find((x) => x.id === chosen.id)
        if (num(o?.amount)) set('agreed_value', Number(o!.amount))
      }
      if (chosen?.kind === 'hull') {
        const a = w.src!.hullAlts.find((x) => x.id === chosen.id)
        if (num(a?.agreedValue)) set('agreed_value', Number(a!.agreedValue))
      }
      // The record's figures (the record wins)
      const hm = this.recAmount(rec, 'H&M Value')
      const ivv = this.recAmount(rec, 'IV Value')
      const si = this.recAmount(rec, 'Sum Insured')
      const lol = this.recAmount(rec, 'Limit of Liability')
      if (code === 'H' && hm != null) set('agreed_value', hm)
      if (code === 'H' && ivv != null) set('iv_value', ivv)
      if (code === 'W' && si != null) set('agreed_value', si)
      if (lol != null) lolByVessel[nq] = lol
      if (code === 'W') {
        const r = parseWarRate(rec?.values['War Rate']?.text ?? rec?.values['War Rate']?.amount)
        if (r != null && warRate == null) warRate = r
      }
      // Premium: last year's before discounts (both war sections: the quotation's stay)
      const bothWarSections = code === 'W' && !!q.war_excess_enabled
      if (w.main != null && !bothWarSections) {
        set('premium_amount', w.main)
        set('previous_premium', w.main)
        totalMain += w.main
      } else if (!bothWarSections) {
        set('previous_premium', null)
      } else {
        const [cur] = await fk.query(
          'SELECT war_section1_premium s1, war_section2_premium s2 FROM quotation_vessels WHERE id = ?',
          [nq]
        )
        const c = (cur as RowDataPacket[])[0] || {}
        set('previous_section1_premium', c.s1 ?? null)
        set('previous_section2_premium', c.s2 ?? null)
      }
      if (w.iv) {
        totalIv += w.iv
        anyIv = true
      }
      // Discounts on the vessel
      set('ncb_excluded', w.ncb == null && ncbRate != null ? 1 : 0)
      set('ncb_percent', w.ncb != null && w.ncb !== ncbRate ? w.ncb : null)
      set('upcc_excluded', w.upcc == null && upccRate != null ? 1 : 0)
      set('upcc_percent', w.upcc != null && w.upcc !== upccRate ? w.upcc : null)
      set('previous_ncb_percent', w.ncb)
      set('previous_upcc_percent', w.upcc)
      set(
        'previous_payable',
        w.main != null ? premiumBreakdown(w.main, this.rateSource(w.ncb, w.upcc)).payable : null
      )
      set('renews_vdp_id', w.plan.vdpId)
      set('renews_policy_document_id', w.plan.policyId)
      await fk.execute(`UPDATE quotation_vessels SET ${sets.join(', ')} WHERE id = ?`, [
        ...vals,
        nq
      ])

      if (code === 'H' && rec) {
        const scopeFor = single ? null : nq
        const ded = this.recAmount(rec, 'Deductible')
        const amd = this.recAmount(rec, 'AMD')
        const ga = this.recAmount(rec, 'General Average')
        if (ded != null)
          await this.setHullCondition(
            fk,
            newId,
            nq,
            scopeFor,
            /^\s*(<p>)?\s*Deductible of/i,
            'Deductible of%',
            ded
          )
        if (amd != null)
          await this.setHullCondition(
            fk,
            newId,
            nq,
            scopeFor,
            /^\s*(<p>)?\s*Additional Machinery Deductible/i,
            'Additional Machinery Deductible%',
            amd
          )
        if (ga != null) await this.setGa(fk, newId, nq, scopeFor, ga)
      }
    }

    // Quotation level
    const qsets: string[] = []
    const qvals: Val[] = []
    const qset = (c: string, v: Val): void => {
      qsets.push(`${c} = ?`)
      qvals.push(v)
    }
    const [vAll] = await fk.query(
      'SELECT id, vessel_id, premium_amount, agreed_value, iv_value FROM quotation_vessels WHERE quotation_id = ?',
      [newId]
    )
    const vlist = vAll as RowDataPacket[]
    if (totalMain) {
      const sum = round2(vlist.reduce((s, v) => s + (num(v.premium_amount) || 0), 0))
      qset('premium_amount', sum)
      qset('previous_premium_amount', sum)
    }
    if (anyIv) {
      qset('iv_premium_amount', round2(totalIv))
      qset('previous_iv_premium_amount', round2(totalIv))
    } else if (num(q.iv_premium_amount)) qset('previous_iv_premium_amount', q.iv_premium_amount)
    if (single && vlist[0]) {
      if (num(vlist[0].agreed_value) != null) qset('agreed_value', vlist[0].agreed_value)
      if (num(vlist[0].iv_value) != null) qset('iv_value', vlist[0].iv_value)
    }
    if (Object.keys(lolByVessel).length) {
      const amounts = [...new Set(Object.values(lolByVessel))]
      if (single || (amounts.length === 1 && Object.keys(lolByVessel).length === vlist.length)) {
        qset('limit_of_liability_amount', amounts[0])
        qset('limit_of_liability_vessel_amounts', null)
      } else {
        const cur = parseMap(q.limit_of_liability_vessel_amounts)
        qset('limit_of_liability_vessel_amounts', JSON.stringify({ ...cur, ...lolByVessel }))
      }
    }
    if (warRate != null) qset('premium_rate', warRate)
    const first = vlist.find((v) => v.vessel_id === clickedVesselId) || vlist[0]
    if (first?.vessel_id) qset('vessel_id', first.vessel_id)
    if (qsets.length)
      await fk.execute(`UPDATE quotations SET ${qsets.join(', ')} WHERE id = ?`, [...qvals, newId])
    // Deductibles: this year's amounts start as last year's
    await fk.execute(
      `UPDATE quotation_deductibles SET previous_amount = amount, previous_secondary_amount = secondary_amount
        WHERE quotation_id = ?`,
      [newId]
    )
  }

  /** A hull condition with an amount (Deductible of / AMD) for one vessel; added from the
   *  quotation's hull clause when missing */
  private async setHullCondition(
    fk: Exec,
    newId: string,
    nq: string,
    scopeFor: string | null,
    re: RegExp,
    like: string,
    amount: number
  ): Promise<void> {
    const [rows] = await fk.query(
      `SELECT qc.id, qc.amount, qc.vessel_amounts, qc.vessel_scope, hc.text
         FROM quotation_hull_conditions qc
         JOIN hull_clause_conditions hc ON hc.id = qc.hull_condition_id
        WHERE qc.quotation_id = ?`,
      [newId]
    )
    const row = (rows as RowDataPacket[]).find((r) => {
      if (!re.test(String(r.text || ''))) return false
      const s = parseScope(r.vessel_scope)
      return !s.length || s.includes(nq)
    })
    if (row) {
      if (!scopeFor) {
        await fk.execute(
          'UPDATE quotation_hull_conditions SET amount = ?, vessel_amounts = NULL WHERE id = ?',
          [amount, row.id]
        )
        return
      }
      const obj = parseMap(row.vessel_amounts)
      if (
        num(row.amount) != null &&
        Math.abs(Number(row.amount) - amount) < 0.001 &&
        obj[nq] == null
      )
        return
      obj[nq] = amount
      await fk.execute('UPDATE quotation_hull_conditions SET vessel_amounts = ? WHERE id = ?', [
        JSON.stringify(obj),
        row.id
      ])
      return
    }
    // Missing: the condition of the vessel's clause (its own clause, else the quotation's)
    const [own] = await fk.query(
      'SELECT id, hull_clause_id FROM quotation_hull_alternatives WHERE quotation_id = ? AND vessel_scope_id = ?',
      [newId, nq]
    )
    const [shared] = await fk.query(
      'SELECT id, hull_clause_id FROM quotation_hull_alternatives WHERE quotation_id = ? AND vessel_scope_id IS NULL ORDER BY order_index',
      [newId]
    )
    const [qq] = await fk.query('SELECT hull_clause_id FROM quotations WHERE id = ?', [newId])
    const ownAlt = (own as RowDataPacket[])[0]
    const sharedAlt = (shared as RowDataPacket[])[0]
    const clauseId =
      ownAlt?.hull_clause_id ||
      sharedAlt?.hull_clause_id ||
      (qq as RowDataPacket[])[0]?.hull_clause_id
    if (!clauseId) return
    const [master] = await fk.query(
      `SELECT id, condition_section FROM hull_clause_conditions
        WHERE hull_clause_id = ? AND text LIKE ? AND COALESCE(is_hidden, 0) = 0 AND replaced_by IS NULL
        ORDER BY order_index LIMIT 1`,
      [clauseId, like]
    )
    const m = (master as RowDataPacket[])[0]
    if (!m) return
    const [mx] = await fk.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM quotation_hull_conditions WHERE quotation_id = ?',
      [newId]
    )
    await fk.execute(
      `INSERT INTO quotation_hull_conditions (id, quotation_id, hull_condition_id, text_override, condition_section, amount, vessel_amounts, order_index, vessel_scope, alternative_id)
       VALUES (?, ?, ?, NULL, ?, ?, NULL, ?, ?, ?)`,
      [
        uuidv4(),
        newId,
        m.id,
        m.condition_section || 'both',
        amount,
        Number((mx as RowDataPacket[])[0]?.n) || 0,
        scopeFor ? JSON.stringify([scopeFor]) : null,
        ownAlt?.id || sharedAlt?.id || null
      ]
    )
  }

  /** The GA clause (hull additional condition with one amount) for one vessel */
  private async setGa(
    fk: Exec,
    newId: string,
    nq: string,
    scopeFor: string | null,
    amount: number
  ): Promise<void> {
    const [rows] = await fk.query(
      `SELECT qa.* FROM quotation_hull_additional_conditions qa
         JOIN hull_additional_conditions h ON h.id = qa.hull_additional_condition_id
        WHERE qa.quotation_id = ? AND (h.id = ? OR h.title = 'GA clause')`,
      [newId, GA_CONDITION_ID]
    )
    const list = rows as RowDataPacket[]
    const row = list.find((r) => {
      const s = parseScope(r.vessel_scope)
      return !s.length || s.includes(nq)
    })
    if (row && num(row.amount) != null && Math.abs(Number(row.amount) - amount) < 0.001) return
    if (row) {
      const s = parseScope(row.vessel_scope)
      if (!scopeFor || (s.length === 1 && s[0] === nq)) {
        await fk.execute(
          'UPDATE quotation_hull_additional_conditions SET amount = ? WHERE id = ?',
          [amount, row.id]
        )
        return
      }
      // Shared with other vessels at another amount: this vessel gets its own
      const [vs] = await fk.query('SELECT id FROM quotation_vessels WHERE quotation_id = ?', [
        newId
      ])
      const others = (s.length ? s : (vs as RowDataPacket[]).map((v) => String(v.id))).filter(
        (x) => x !== nq
      )
      await fk.execute(
        'UPDATE quotation_hull_additional_conditions SET vessel_scope = ? WHERE id = ?',
        [JSON.stringify(others), row.id]
      )
    }
    // The latest GA clause wording
    let gaId = GA_CONDITION_ID
    const [latest] = await fk.query(
      `SELECT id FROM hull_additional_conditions
        WHERE (id = ? OR title = 'GA clause') AND replaced_by IS NULL AND COALESCE(is_hidden, 0) = 0
        ORDER BY created_at DESC LIMIT 1`,
      [GA_CONDITION_ID]
    )
    if ((latest as RowDataPacket[])[0]) gaId = (latest as RowDataPacket[])[0].id
    const [mx] = await fk.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM quotation_hull_additional_conditions WHERE quotation_id = ?',
      [newId]
    )
    await fk.execute(
      `INSERT INTO quotation_hull_additional_conditions (id, quotation_id, hull_additional_condition_id, text_override, order_index, vessel_scope, alternative_id, amount)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
      [
        uuidv4(),
        newId,
        row?.hull_additional_condition_id || gaId,
        Number((mx as RowDataPacket[])[0]?.n) || 0,
        scopeFor ? JSON.stringify([scopeFor]) : null,
        row?.alternative_id ?? null,
        amount
      ]
    )
  }

  /** V1..Vn in order, and each vessel's details as they are today */
  private async finishVessels(fk: Exec, newId: string): Promise<void> {
    const [rows] = await fk.query(
      'SELECT id, vessel_id FROM quotation_vessels WHERE quotation_id = ? ORDER BY order_index, id',
      [newId]
    )
    let i = 0
    for (const qv of rows as RowDataPacket[]) {
      const sets = ['order_index = ?', 'vessel_label = ?']
      const vals: Val[] = [i, `V${i + 1}`]
      i++
      if (qv.vessel_id) {
        const [vr] = await fk.query(
          `SELECT v.name, v.imo_number, v.registry_number, v.built_year, v.rebuilt_year, v.gross_tonnage,
                  v.call_sign, v.vessel_type, vt.name AS type_name, fs.name AS flag_name,
                  COALESCE(cs.name, v.classification_society) AS class_name
             FROM vessels v
             LEFT JOIN vessel_types vt ON vt.id = v.vessel_type_id
             LEFT JOIN flag_states fs ON fs.id = v.flag_state_id
             LEFT JOIN classification_societies cs ON cs.id = v.classification_society
            WHERE v.id = ?`,
          [qv.vessel_id]
        )
        const v = (vr as RowDataPacket[])[0]
        if (v) {
          sets.push(
            'name = ?',
            'imo_number = ?',
            'registry_number = ?',
            'built_year = ?',
            'rebuilt_year = ?',
            'gross_tonnage = ?',
            'flag = ?',
            'vessel_type = ?',
            'classification = ?',
            'call_sign = ?'
          )
          vals.push(
            v.name,
            v.imo_number,
            v.registry_number,
            v.built_year,
            v.rebuilt_year,
            v.gross_tonnage,
            v.flag_name || '',
            v.type_name || v.vessel_type || null,
            v.class_name || '',
            v.call_sign
          )
        }
      }
      await fk.execute(`UPDATE quotation_vessels SET ${sets.join(', ')} WHERE id = ?`, [
        ...vals,
        qv.id
      ])
    }
  }

  /** No quotation to start from for any vessel: a new renewal with the vessels and the
   *  records' figures */
  private async createBlank(
    works: VesselWork[],
    typeId: string,
    createdBy: string,
    periodText: string
  ): Promise<string> {
    const q = await this.db.addQuotation({
      quotationTypeId: typeId,
      vesselId: works[0]?.plan.vesselId,
      isRenewal: true,
      createdBy,
      periodText,
      quotationDate: localTodayISO()
    })
    const fk = await this.db.fkOff()
    try {
      const qvMap = new Map<string, string>()
      for (const w of works)
        qvMap.set(w.plan.vesselId, await this.addPlainVessel(fk, q.id, w.plan.vesselId))
      await this.finishVessels(fk, q.id)
      // The record's figures (no quotation: premiums and values only)
      let total = 0
      for (const w of works) {
        const nq = qvMap.get(w.plan.vesselId)!
        if (w.main == null) continue
        total += w.main
        await fk.execute(
          `UPDATE quotation_vessels SET premium_amount = ?, previous_premium = ?, previous_ncb_percent = ?,
                  previous_upcc_percent = ?, previous_payable = ?, renews_vdp_id = ? WHERE id = ?`,
          [
            w.main,
            w.main,
            w.ncb,
            w.upcc,
            premiumBreakdown(w.main, this.rateSource(w.ncb, w.upcc)).payable,
            w.plan.vdpId,
            nq
          ]
        )
      }
      if (total)
        await fk.execute(
          'UPDATE quotations SET premium_amount = ?, previous_premium_amount = ? WHERE id = ?',
          [round2(total), round2(total), q.id]
        )
    } catch (e) {
      await fk.done()
      await this.db.purgeQuotationRows(q.id).catch(() => undefined)
      throw e
    } finally {
      await fk.done()
    }
    return q.id
  }

  /** The customer of the policy renewed: it may have been changed since its quotation */
  private async takeCustomer(newId: string, vdpId: string | null | undefined): Promise<void> {
    if (!vdpId) return
    const [p] = await this.rows(
      `SELECT e.id, e.name, COALESCE(p.customer_type, IF(p.broker_entity_id IS NULL, NULL, 'broker')) AS type
         FROM vessel_dynamic_policies p
         JOIN entities e ON e.id = COALESCE(p.customer_entity_id, p.broker_entity_id)
        WHERE p.id = ?`,
      [vdpId]
    )
    if (!p) return
    await this.pool.execute(
      `UPDATE quotations SET customer_entity_id = ?, co_name = ?,
              customer_type = COALESCE(?, customer_type) WHERE id = ?`,
      [p.id, p.name, p.type, newId]
    )
  }

  /** Assureds rebuilt from each vessel's registry (a copied quotation can carry another
   *  vessel's assureds or miss a new owner); the c/o role becomes the broker line */
  private async rebuildAssureds(newId: string): Promise<void> {
    await this.pool.execute('DELETE FROM quotation_assureds WHERE quotation_id = ?', [newId])
    await this.pool.execute('DELETE FROM quotation_assured_groups WHERE quotation_id = ?', [newId])
    const vessels = await this.db.getQuotationVessels(newId)
    const roles = await this.db.getAssuredRoles()
    const roleOrder = new Map(
      (Array.isArray(roles) ? roles : []).map((r, i) => [r.name?.toLowerCase(), r.order ?? i])
    )
    const entities = await this.db.getEntities()
    const byId = new Map((Array.isArray(entities) ? entities : []).map((e) => [e.id, e]))
    const multi = vessels.length > 1
    let order = 0
    let coName: string | null = null
    for (const qv of vessels) {
      if (!qv.vesselId) continue
      const seen = new Set<string>()
      const list: VesselAssured[] = await this.db.getVesselAssureds(qv.vesselId)
      const sorted = [...(Array.isArray(list) ? list : [])].sort(
        (a, b) =>
          (roleOrder.get(a.role?.toLowerCase()) ?? 999) -
          (roleOrder.get(b.role?.toLowerCase()) ?? 999)
      )
      for (const va of sorted) {
        if (va.role && va.role.toLowerCase().replace(/[^a-z]/g, '') === 'co') {
          if (!coName) coName = byId.get(va.entityId)?.name || null
          continue
        }
        const key = `${va.entityId || ''}:${(va.role || '').toLowerCase()}`
        if (va.entityId && seen.has(key)) continue
        const e = byId.get(va.entityId)
        if (!e) continue
        await this.db.addQuotationAssured({
          quotationId: newId,
          entityId: va.entityId,
          name: e.name,
          role: va.role || undefined,
          vesselLabel: multi ? qv.vesselLabel : undefined,
          order: order++
        })
        if (va.entityId) seen.add(key)
      }
    }
    if (coName)
      await this.pool.execute(
        "UPDATE quotations SET co_name = ? WHERE id = ? AND (co_name IS NULL OR co_name = '')",
        [coName, newId]
      )
  }
}
