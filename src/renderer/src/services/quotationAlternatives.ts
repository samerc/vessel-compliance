import type { Quotation } from '../../../shared/types'
import { stripHtml } from '../utils/htmlToPdfText'
import {
  formatCurrency,
  gatherData,
  replaceDedPlaceholders,
  resolveIacsWarranty,
  stripClauseRef,
  vesselScopeSuffix
} from './QuotationExportService'

/** One condition, warranty, deductible or exclusion, and the alternatives that have it */
export interface ComparedItem {
  ref: string
  text: string
  altIds: string[]
}

export interface ComparedSection {
  title: string
  items: ComparedItem[]
}

const ORDER = [
  'Clause',
  'Conditions',
  'Increased Value conditions',
  'Additional conditions',
  'Additional clauses',
  'Warranties',
  'Survey warranties',
  'Deductibles',
  'Exclusions'
]

/** An amount in a wording: in its placeholder, else at the end (as the export prints it) */
function withAmount(
  text: string,
  placeholder: string | undefined,
  amount: string,
  append: boolean
): string {
  if (placeholder && text.includes(placeholder)) return text.split(placeholder).join(amount)
  return append ? `${text.trimEnd()} ${amount}` : text
}

/**
 * What each alternative of a quotation includes, in the wording the quotation prints (P&I / FD&D
 * alternatives, else the hull ones). Only reads. The same clause worded differently in two
 * alternatives gives two items, so the difference shows.
 */
export async function compareAlternatives(quotation: Quotation): Promise<ComparedSection[]> {
  const data = await gatherData(quotation, { keepSnapshot: false })
  const isPi = data.piAlternatives.length > 0
  const allIds = (isPi ? data.piAlternatives : data.hullAlternatives).map((a) => a.id)
  const currency = data.quotation.premiumCurrency || 'USD'
  const scoped = (scope?: string[] | null): string =>
    vesselScopeSuffix(scope, data.quotationVessels)

  const sections = new Map<string, Map<string, ComparedItem>>()
  const add = (title: string, ref: string, wording: string, altIds: string[]): void => {
    const text = stripHtml(wording).trim()
    if (!text && !ref) return
    if (!sections.has(title)) sections.set(title, new Map())
    const items = sections.get(title)!
    // A full stop more or less, or capitals, is not a difference
    const key = `${ref}|${text
      .replace(/[\s.]+/g, ' ')
      .trim()
      .toLowerCase()}`
    const item = items.get(key) || { ref, text, altIds: [] }
    item.altIds = allIds.filter((id) => item.altIds.includes(id) || altIds.includes(id))
    items.set(key, item)
  }
  const of = (altId?: string | null): string[] => (altId ? [altId] : allIds)

  // ---- P&I / FD&D conditions ----
  const isFdd = data.quotation.quotationTypeCode === 'F'
  for (const clause of data.allClauses) {
    const rows = data.clauseAltIds[clause.id]
    if (!rows) continue
    for (const altId of allIds) {
      if (!rows.includes(null) && !rows.includes(altId)) continue
      const desc =
        data.clauseOverrides[`${clause.id}::${altId}`] ||
        data.clauseOverrides[clause.id] ||
        clause.description ||
        ''
      const name = isFdd ? '' : stripClauseRef(clause.name || '')
      add(
        'Conditions',
        isFdd ? clause.name || `Cl. ${clause.clauseNumber}` : `Cl. ${clause.clauseNumber}`,
        [name, desc].filter(Boolean).join(' – ') + scoped(data.clauseVesselScopes[clause.id]),
        [altId]
      )
    }
  }
  for (const ac of data.additionalClauses) {
    const def = data.allAdditionalClauses.find((a) => a.id === ac.piAdditionalClauseId)
    const text = ac.customText || def?.text
    if (text)
      add(
        'Additional clauses',
        def?.code || '',
        text + scoped(ac.vesselScope),
        of(ac.alternativeId)
      )
  }

  // ---- Hull conditions ----
  if (!isPi) {
    const ivClauseId = data.quotation.ivEnabled ? data.quotation.ivClauseId : null
    for (const alt of data.hullAlternatives) {
      const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
      if (clause) add('Clause', '', clause.description || clause.name, [alt.id])
    }
    const ivClause = data.hullClauses.find((c) => c.id === ivClauseId)
    if (ivClause)
      add('Increased Value conditions', '', ivClause.description || ivClause.name, allIds)
    const defs = new Map(data.allHullConditions.map((c) => [c.id, c]))
    const conditions = [...data.hullConditions].sort(
      (a, b) =>
        parseFloat(defs.get(a.hullConditionId)?.conditionNumber || '0') -
        parseFloat(defs.get(b.hullConditionId)?.conditionNumber || '0')
    )
    for (const qc of conditions) {
      const def = defs.get(qc.hullConditionId)
      if (!def) continue
      const isIv = !!ivClauseId && def.hullClauseId === ivClauseId
      const alts = isIv
        ? allIds
        : data.hullAlternatives
            .filter(
              (a) =>
                a.hullClauseId === def.hullClauseId &&
                (!qc.alternativeId || qc.alternativeId === a.id)
            )
            .map((a) => a.id)
      if (alts.length === 0) continue
      const title = isIv ? 'Increased Value conditions' : 'Conditions'
      const ref = `Cl. ${def.conditionNumber}`
      const wording = qc.textOverride || def.text
      const vesselAmounts = def.hasAmount ? qc.vesselAmounts || {} : {}
      const perVessel = data.quotationVessels.filter((v) => vesselAmounts[v.id] != null)
      if (perVessel.length > 0) {
        for (const v of perVessel)
          add(
            title,
            ref,
            withAmount(
              wording,
              def.amountPlaceholder,
              formatCurrency(vesselAmounts[v.id], currency),
              true
            ) + scoped([v.id]),
            alts
          )
        continue
      }
      const amount =
        qc.amount ??
        data.hullConditions.find(
          (c) => c.hullConditionId === qc.hullConditionId && c.amount != null
        )?.amount
      add(
        title,
        ref,
        (def.hasAmount && amount != null
          ? withAmount(wording, def.amountPlaceholder, formatCurrency(amount, currency), true)
          : wording) + scoped(qc.vesselScope),
        alts
      )
    }
    for (const qa of data.hullAdditionalConditions) {
      const def = data.allHullAdditionalConditions.find(
        (c) => c.id === qa.hullAdditionalConditionId
      )
      if (!def) continue
      // Linked to some clauses only: for the alternatives on those clauses
      const clauseIds = def.hullClauseIds || []
      const matched = data.hullAlternatives
        .filter((a) => clauseIds.length === 0 || clauseIds.includes(a.hullClauseId))
        .map((a) => a.id)
      const isIv = matched.length === 0 && !!ivClauseId && clauseIds.includes(ivClauseId)
      if (matched.length === 0 && !isIv) continue
      const amount = qa.amount != null ? formatCurrency(qa.amount, currency) : ''
      let wording = qa.textOverride || def.text
      if (def.hasAmount && amount)
        wording = withAmount(wording, def.amountPlaceholder, amount, false)
      add(
        isIv ? 'Increased Value conditions' : 'Additional conditions',
        '',
        wording.replace(/\{currency\}/g, currency).replace(/\{amount\}/g, amount) +
          scoped(qa.vesselScope),
        isIv ? allIds : matched
      )
    }
    for (const cc of data.hullCustomConditions)
      add('Additional conditions', cc.title || '', cc.text + scoped(cc.vesselScope), allIds)
  }

  // ---- Warranties, deductibles, exclusions ----
  for (const id of data.selectedWarrantyIds) {
    const w = data.allWarranties.find((x) => x.id === id)
    if (!w) continue
    for (const line of resolveIacsWarranty(w.text, data.warrantyVesselScopes[id], data))
      add('Warranties', '', line.text + scoped(line.vesselScope), of(data.warrantyAltIds[id]))
  }
  for (const cw of data.customWarranties)
    add('Warranties', '', cw.text + scoped(cw.vesselScope), of(cw.alternativeId))
  for (const sw of data.surveyWarranties)
    add('Survey warranties', '', sw.text + scoped(sw.vesselScope), of(sw.alternativeId))
  for (const d of data.deductibles) {
    const main = replaceDedPlaceholders(d.description || d.title || '', d.currency, d.amount)
    const second = d.secondaryDescription
      ? `\n${d.secondaryAmount != null ? `${formatCurrency(d.secondaryAmount, d.currency)} ` : ''}${replaceDedPlaceholders(d.secondaryDescription, d.currency, d.secondaryAmount)}`
      : ''
    const amounts = Object.entries(d.vesselAmounts || {})
      .filter(([, amount]) => amount != null)
      .map(([vesselId, amount]) => `\n${formatCurrency(amount, d.currency)}${scoped([vesselId])}`)
      .join('')
    add(
      'Deductibles',
      d.amount != null ? formatCurrency(d.amount, d.currency) : '',
      main + scoped(d.vesselScope) + second + amounts,
      of(d.alternativeId)
    )
  }
  for (const td of data.textDeductibles)
    add('Deductibles', '', td.text + scoped(td.vesselScope), of(td.alternativeId))
  for (const se of data.selectedExclusions) {
    const text = se.customText || data.allExclusions.find((e) => e.id === se.piExclusionId)?.text
    if (text) add('Exclusions', '', text + scoped(se.vesselScope), of(se.alternativeId))
  }
  for (const ce of data.customExclusions)
    add('Exclusions', '', ce.text + scoped(ce.vesselScope), of(ce.alternativeId))

  return ORDER.filter((title) => sections.has(title)).map((title) => ({
    title,
    items: [...sections.get(title)!.values()]
  }))
}
