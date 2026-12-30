import { useState, useEffect, useEffectEvent, useRef } from 'react'
import { parsePeriodMonths } from '../../../../shared/periodText'
import { instalmentDay, nonRefundableAfter } from '../../../../shared/quotationDefaults'
import {
  Quotation,
  QuotationInstalment,
  QuotationPIAlternative,
  QuotationHullAlternative,
  QuotationVessel,
  PISectionTexts,
  InstalmentDefaults,
  PremiumTextTemplate,
  HullClause,
  QuotationAgreedValueOption,
  WarSettings,
  QuotationDiscount
} from '../../../../shared/types'
import RichTextEditor, { type PlaceholderItem } from '../RichTextEditor'
import { stripHtml } from '../../utils/htmlToPdfText'
import { ALT_COLORS } from './sharedUtils'
import { SECTION_LABELS, getDefaultSectionOrder } from '../quotationSettingsConstants'
import { Plus, Trash2 } from 'lucide-react'
import { asArray, ok, isIpcError } from '../../utils/ipc'
import { MoneyInput } from './shared'
import { Field, useDragSort, DragHandle, moveInArray } from '../ui'
import { DEFAULT_UPCC_TITLE } from '../../utils/surveyWarrantyText'
import { isPiLike } from '../../../../shared/quotationTypes'
import {
  computePayablePremium,
  hullClausesPerVesselOnly,
  quotationIvPayable,
  round2,
  warSection2
} from '../../../../shared/premium'
import { cachedSetting, masterData } from './masterDataCache'
import { htmlToPlainText } from '../../utils/htmlToDocx'
import {
  increasePercent,
  roundPremium,
  parsePercent,
  formatPercent
} from '../../utils/premiumIncrease'
import { confirmDialog } from '../DialogHost'

/** Sections an additional discount's wording can be placed in (besides its own section) */
const DISCOUNT_PLACEMENTS = ['premium', 'ncb', 'upcc']

/** Placeholders a discount's wording can use (resolved in the quotation and policy exports) */
const DISCOUNT_FIELDS: PlaceholderItem[] = [
  { key: '{amount}', label: 'Discount amount (with currency)', category: 'Discount' },
  { key: '{percentage}', label: 'Discount percentage', category: 'Discount' },
  { key: '{currency}', label: 'Premium currency', category: 'Discount' }
]

/**
 * The % of a premium over the previous one. Typing a % sets the premium (previous + %, rounded
 * so the instalments are whole); typing the premium changes the % shown (2 decimals).
 */
function IncreaseInput({
  previous,
  current,
  instalment,
  onApply,
  label
}: {
  previous: number | null | undefined
  current: number | null | undefined
  instalment: (premium: number) => number
  onApply: (premium: number) => void
  label: string
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const pct = increasePercent(previous, current)
  const hasPrevious = !!previous && previous > 0
  const commit = (): void => {
    if (draft == null) return
    const p = parsePercent(draft)
    setDraft(null)
    if (p == null || !hasPrevious) return
    const next = roundPremium(previous! * (1 + p / 100), instalment)
    if (next !== current) onApply(next)
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
      <input
        type="text"
        inputMode="decimal"
        value={draft ?? (pct != null ? formatPercent(pct) : '')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(null)
            e.currentTarget.blur()
          }
        }}
        disabled={!hasPrevious}
        placeholder="%"
        aria-label={`${label} increase %`}
        title={
          hasPrevious
            ? 'Increase over the previous premium. Type a % to set the premium (rounded so the instalments are whole)'
            : 'Fill the previous premium first'
        }
        style={{
          width: '62px',
          padding: '3px 5px',
          textAlign: 'right',
          fontSize: '0.76rem'
        }}
      />
      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>%</span>
    </span>
  )
}

export default function PremiumTab({
  quotation,
  updateField,
  setQ,
  getEffectiveText
}: {
  quotation: Quotation
  updateField: (f: string, v: unknown) => void
  setQ: (fn: (p: Quotation) => Quotation) => void
  showSuccess: (m: string) => void
  showError: (m: string) => void
  isLight: boolean
  getEffectiveText: (key: keyof PISectionTexts) => string
}): React.JSX.Element {
  const [instalments, setInstalments] = useState<QuotationInstalment[]>([])
  const [instalmentDefaults, setInstalmentDefaults] = useState<InstalmentDefaults>({})
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [hullAlternatives, setHullAlternatives] = useState<QuotationHullAlternative[]>([])
  const [hullClauses, setHullClauses] = useState<HullClause[]>([])
  const [piAlternatives, setPiAlternatives] = useState<QuotationPIAlternative[]>([])
  const [ncbTemplates, setNcbTemplates] = useState<PremiumTextTemplate[]>([])
  const [upccTemplates, setUpccTemplates] = useState<PremiumTextTemplate[]>([])
  const [valueOptions, setValueOptions] = useState<QuotationAgreedValueOption[]>([])
  const [warSettings, setWarSettings] = useState<WarSettings | null>(null)
  const [lolOptions, setLolOptions] = useState<
    {
      id: string
      label: string | null
      amount: number
      currency: string
      premiumAmount: number | null
      order: number
    }[]
  >([])
  // Per-vessel premium under each hull alternative, keyed `${altId}:${vesselId}`
  const [altVesselPrems, setAltVesselPrems] = useState<Record<string, number>>({})
  const [discounts, setDiscounts] = useState<QuotationDiscount[]>([])
  // Drag a discount by its handle (or Up / Down on it): the order they are deducted in
  const discountSort = useDragSort(discounts.length, (from, to) => {
    const arr = moveInArray(discounts, from, to)
    setDiscounts(arr)
    void window.api.quotationDiscountReorder(arr.map((x) => x.id))
  })
  // Vessels of a new-business quotation that already have a policy of this type with us
  const [alreadyInsured, setAlreadyInsured] = useState<string[]>([])
  const linkedVesselKey = qVessels
    .filter((v) => v.vesselId)
    .map((v) => v.vesselId)
    .join(',')
  useEffect(() => {
    if (quotation.isRenewal || !quotation.quotationTypeId || !linkedVesselKey) return
    let live = true
    const typeId = quotation.quotationTypeId
    Promise.all(
      qVessels
        .filter((v) => v.vesselId)
        .map(async (v) => {
          const pols = await window.api.getVesselDynamicPolicies(v.vesselId!).catch(() => [])
          const has =
            Array.isArray(pols) &&
            pols.some((p) => p.policyTypeId === typeId && p.status !== 'cancelled')
          return has ? v.name || '' : null
        })
    )
      .then((names) => live && setAlreadyInsured(names.filter((n): n is string => n !== null)))
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotation.isRenewal, quotation.quotationTypeId, linkedVesselKey])

  const loadDiscounts = async (): Promise<void> => {
    const d = await window.api.quotationDiscountGetByQuotation(quotation.id)
    setDiscounts(Array.isArray(d) ? d : [])
  }

  const loadInstalments = async (): Promise<void> => {
    const insts = await window.api.getQuotationInstalments(quotation.id)
    if (
      !quotation.policyCover &&
      Array.isArray(insts) &&
      insts.length === 0 &&
      (quotation.numInstalments || 1) >= 1
    ) {
      // Auto-create instalment records on first load
      await handleSaveInstalments(quotation.numInstalments || 1)
      return
    }
    setInstalments(insts)
  }
  const loadVessels = async (): Promise<void> => {
    setQVessels(asArray(await window.api.getQuotationVessels(quotation.id)))
  }

  const updateAlternativePremium = async (altId: string, amount: number | null): Promise<void> => {
    await window.api.hullUpdateQuotationAlternative(altId, { premiumAmount: amount })
    setHullAlternatives((prev) =>
      prev.map((a) => (a.id === altId ? { ...a, premiumAmount: amount || undefined } : a))
    )
    // Sync total to quotation
    const newTotal = hullAlternatives.reduce(
      (sum, a) => sum + (a.id === altId ? amount || 0 : a.premiumAmount || 0),
      0
    )
    setQ((p) => ({ ...p, premiumAmount: newTotal || undefined }))
    updateField('premiumAmount', newTotal || null)
  }

  const updatePIAlternativePremium = async (
    altId: string,
    amount: number | null
  ): Promise<void> => {
    ok(await window.api.piUpdateQuotationAlternative(altId, { premiumAmount: amount }))
    setPiAlternatives((prev) =>
      prev.map((a) => (a.id === altId ? { ...a, premiumAmount: amount || undefined } : a))
    )
  }

  // Fleet P&I / FD&D matrix: same as hull; the alternative keeps the total of its vessels.
  const updatePIAltVesselPremium = async (
    altId: string,
    vesselId: string,
    amount: number | null
  ): Promise<void> => {
    setAltVesselPrems((prev) => ({ ...prev, [`${altId}:${vesselId}`]: amount || 0 }))
    const newAltTotal = ok(await window.api.piSetAltVesselPremium(altId, vesselId, amount))
    setPiAlternatives((prev) =>
      prev.map((a) => (a.id === altId ? { ...a, premiumAmount: newAltTotal || undefined } : a))
    )
  }

  // Fleet hull matrix: set a vessel's premium under an alternative; adapter recomputes the alt total.
  const updateAltVesselPremium = async (
    altId: string,
    vesselId: string,
    amount: number | null
  ): Promise<void> => {
    setAltVesselPrems((prev) => ({ ...prev, [`${altId}:${vesselId}`]: amount || 0 }))
    const newAltTotal = await window.api.hullSetAltVesselPremium(altId, vesselId, amount)
    setHullAlternatives((prev) =>
      prev.map((a) => (a.id === altId ? { ...a, premiumAmount: newAltTotal || undefined } : a))
    )
    const newTotal = hullAlternatives.reduce(
      (sum, a) => sum + (a.id === altId ? newAltTotal || 0 : a.premiumAmount || 0),
      0
    )
    setQ((p) => ({ ...p, premiumAmount: newTotal || undefined }))
    updateField('premiumAmount', newTotal || null)
  }

  const handleSaveInstalments = async (count: number): Promise<void> => {
    const countChanged = count !== instalments.length
    const insts: { instalmentNumber: number; daysFromInception: number }[] = []
    for (let i = 0; i < count; i++) {
      if (countChanged) {
        // Count changed — always use admin defaults or hardcoded defaults
        insts.push({
          instalmentNumber: i + 1,
          daysFromInception: instalmentDay(count, i, instalmentDefaults)
        })
      } else {
        // Count unchanged — preserve existing values
        const existing = instalments.find((inst) => inst.instalmentNumber === i + 1)
        insts.push({
          instalmentNumber: i + 1,
          daysFromInception:
            existing?.daysFromInception ?? instalmentDay(count, i, instalmentDefaults)
        })
      }
    }
    await window.api.setQuotationInstalments(quotation.id, insts)
    loadInstalments()

    // Auto-set non-refundable based on instalment count
    const next = nonRefundableAfter(quotation.nonRefundableType, count)
    if (next) {
      setQ((p) => ({
        ...p,
        nonRefundableType: next.type,
        nonRefundablePercent: next.percent ?? undefined
      }))
      updateField('nonRefundableType', next.type)
      updateField('nonRefundablePercent', next.percent)
    }
  }

  // Initial load, once on mount (the event reads the latest props/state when it runs)
  const loadOnMount = useEffectEvent((): void => {
    loadInstalments()
    loadDiscounts()
    loadVessels()
    masterData('piGetInstalmentDefaults').then((d) => setInstalmentDefaults(d || {}))
    // Populate outstanding premium text if enabled but empty (new quotation default)
    if (quotation.outstandingPremiumEnabled && !quotation.outstandingPremiumText) {
      Promise.all([masterData('piGetSectionTexts'), cachedSetting('policyExportSettings')])
        .then(([globalTexts, policyRaw]) => {
          const qDefault = globalTexts?.outstandingPremiumDefaultText
          const pDefault = policyRaw ? JSON.parse(policyRaw).outstandingPremiumDefaultText : null
          // The Standard Texts default is rich text ("<p>...</p>"); this notice is plain text
          const text = htmlToPlainText(
            qDefault || pDefault || 'All outstanding premium to be settled prior inception'
          )
          setQ((p) => ({ ...p, outstandingPremiumText: text }))
          updateField('outstandingPremiumText', text)
        })
        .catch(() => {})
    }
    masterData('premiumGetTextTemplates')
      .then((res) => {
        const all = Array.isArray(res) ? res : []
        setNcbTemplates(all.filter((t) => t.type === 'ncb'))
        setUpccTemplates(all.filter((t) => t.type === 'upcc'))
      })
      .catch(() => {})
    if (quotation.quotationTypeCode === 'H') {
      window.api
        .hullGetQuotationAlternatives(quotation.id)
        .then((a) => setHullAlternatives(Array.isArray(a) ? a : []))
      masterData('hullGetClauses').then((c) => setHullClauses(Array.isArray(c) ? c : []))
      window.api
        .hullGetAgreedValueOptions(quotation.id)
        .then((o) => setValueOptions(Array.isArray(o) ? o : []))
        .catch(() => {})
      window.api
        .hullGetAltVesselPremiums(quotation.id)
        .then((rows) => {
          const m: Record<string, number> = {}
          for (const r of Array.isArray(rows) ? rows : [])
            if (r.premiumAmount != null)
              m[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
          setAltVesselPrems(m)
        })
        .catch(() => {})
    }
    if (isPiLike(quotation.quotationTypeCode)) {
      window.api
        .piGetQuotationAlternatives(quotation.id)
        .then((a) => setPiAlternatives(Array.isArray(a) ? a : []))
      window.api
        .lolGetOptions(quotation.id)
        .then((o) => setLolOptions(Array.isArray(o) ? o : []))
        .catch(() => {})
      window.api
        .piGetAltVesselPremiums(quotation.id)
        .then((rows) => {
          const m: Record<string, number> = {}
          for (const r of Array.isArray(rows) ? rows : [])
            if (r.premiumAmount != null)
              m[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
          setAltVesselPrems(m)
        })
        .catch(() => {})
    }
    if (quotation.quotationTypeCode === 'W') {
      window.api
        .warGetSettings()
        .then((s) => {
          if (s && !isIpcError(s)) setWarSettings(s)
        })
        .catch(() => {})
    }
  })
  useEffect(() => {
    // every state update in loadOnMount happens after an await / in a .then callback
    void (async () => {
      await Promise.resolve()
      loadOnMount()
    })()
  }, [])

  // Pro-rata: auto-detect from periodText
  const isCargo = quotation.quotationTypeCode === 'C'
  const proRataDetectRan = useRef(false)
  const detectProRata = useEffectEvent((): void => {
    if (isCargo || proRataDetectRan.current) return
    proRataDetectRan.current = true
    const months = parsePeriodMonths(quotation.periodText)
    if (months !== null && months < 12 && !quotation.isProRata) {
      setQ((p) => ({ ...p, isProRata: true, proRataMonths: months }))
      updateField('isProRata', true)
      updateField('proRataMonths', months)
    } else if (
      months !== null &&
      months >= 12 &&
      quotation.isProRata &&
      !quotation.annualPremiumAmount
    ) {
      setQ((p) => ({ ...p, isProRata: false }))
      updateField('isProRata', false)
    }
  })
  useEffect(() => {
    detectProRata()
  }, [quotation.periodText])

  const proRataMonths = Math.max(
    0,
    quotation.proRataMonths || parsePeriodMonths(quotation.periodText) || 0
  )
  const computeProRata = (annual: number): number =>
    proRataMonths > 0 ? Math.round((annual / 12) * proRataMonths * 100) / 100 : 0

  // Conditional discounts (granted later) are worded only, never deducted from the premium
  const deducted = discounts.filter((d) => !d.excludeFromPremium)
  const hasDiscount = quotation.ncbEnabled || quotation.upccEnabled || deducted.length > 0
  // Apply the generic per-quotation discounts sequentially (after NCB/UPCC) to an amount
  const applyExtraDiscounts = (amt: number): number => {
    let r = amt
    for (const d of deducted) {
      if (d.discountType === 'amount') r -= d.amount || 0
      else r -= (r * (d.percent || 0)) / 100
    }
    return r
  }
  // Only apply a discount when its feature is enabled — a disabled NCB/UPCC can still carry a
  // leftover percent/amount in the DB, which must NOT reduce the payable premium.
  const ncbType = quotation.ncbDiscountType || 'percentage'
  const ncbPct = quotation.ncbEnabled ? quotation.ncbDiscountPercent || 0 : 0
  const ncbFixedAmt = quotation.ncbEnabled ? quotation.ncbDiscountAmount || 0 : 0
  const upccType = quotation.upccDiscountType || 'percentage'
  const upccPct = quotation.upccEnabled ? quotation.upccDiscountPercent || 0 : 0
  const upccFixedAmt = quotation.upccEnabled ? quotation.upccDiscountAmount || 0 : 0
  const isMultiVessel = qVessels.length >= 2
  const piMultiAlt = isPiLike(quotation.quotationTypeCode) && piAlternatives.length > 1
  // Hull quotes with alternatives price per alternative (not per vessel), regardless of vessel
  // count. A vessel with only its own clause wording is not an alternative: priced per vessel.
  const hullMultiAlt =
    quotation.quotationTypeCode === 'H' &&
    !hullClausesPerVesselOnly(hullAlternatives) &&
    (hullAlternatives.filter((a) => !a.vesselScopeId).length > 1 ||
      hullAlternatives.some((a) => a.vesselScopeId))
  const technicalPremium =
    isMultiVessel && !hullMultiAlt && !piMultiAlt
      ? qVessels.reduce((sum, v) => sum + (v.premiumAmount || 0), 0)
      : quotation.premiumAmount || 0

  // A vessel can have its own UPCC and NCB rates (empty = the quotation's)
  const vUpccPct = (v: (typeof qVessels)[0]): number =>
    quotation.upccEnabled ? (v.upccPercent ?? upccPct) : 0
  const vNcbPct = (v: (typeof qVessels)[0]): number =>
    quotation.ncbEnabled ? (v.ncbPercent ?? ncbPct) : 0
  // Per-vessel payable respecting NCB/UPCC exclusion flags
  const vesselPayable = (v: (typeof qVessels)[0]): number => {
    const tech = v.premiumAmount || 0
    const nd = v.ncbExcluded ? 0 : ncbType === 'amount' ? ncbFixedAmt : (tech * vNcbPct(v)) / 100
    const an = tech - nd
    const ud = v.upccExcluded ? 0 : upccType === 'amount' ? upccFixedAmt : (an * vUpccPct(v)) / 100
    return applyExtraDiscounts(an - ud)
  }

  const ncbDeduction = ncbType === 'amount' ? ncbFixedAmt : (technicalPremium * ncbPct) / 100
  const afterNcb = technicalPremium - ncbDeduction
  const upccDeduction = upccType === 'amount' ? upccFixedAmt : (afterNcb * upccPct) / 100
  const payablePremium =
    isMultiVessel && !hullMultiAlt && !piMultiAlt && hasDiscount
      ? qVessels.reduce((sum, v) => sum + vesselPayable(v), 0)
      : applyExtraDiscounts(afterNcb - upccDeduction)
  // Increased Value: NCB, UPCC and discounts apply to it as well (as the converter charges it)
  const ivTechnical = quotation.ivEnabled ? quotation.ivPremiumAmount || 0 : 0
  const ivPayable = quotationIvPayable(ivTechnical, quotation, qVessels, discounts)
  const premiumLabel = hasDiscount ? 'Technical Premium' : 'Premium'
  // A new-business quotation has no previous premium: the fields show on renewals only (or
  // when a previous amount was already entered, so it can still be seen and cleared)
  const showPrevious =
    !!quotation.isRenewal ||
    quotation.previousPremiumAmount != null ||
    quotation.previousIvPremiumAmount != null
  const showVesselPrevious =
    !!quotation.isRenewal || qVessels.some((v) => v.previousPremium != null)
  const currency = quotation.premiumCurrency || 'USD'

  // Single vessel table: the payable (after NCB / UPCC / discounts), its instalments under it
  const payCell = (payable: number, tech: number): React.JSX.Element => (
    <td className="num">
      {hasDiscount && <div>{tech > 0 ? fmtAmt(payable) : '-'}</div>}
      {numInst > 1 && tech > 0 && (
        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
          {numInst} × {currency} {fmtAmt(payable / numInst)}
        </div>
      )}
    </td>
  )

  // Previous IV premium + % -> the IV premium
  const renderIvIncrease = (): React.JSX.Element => (
    <IncreaseInput
      label="IV premium"
      previous={quotation.previousIvPremiumAmount}
      current={quotation.ivPremiumAmount}
      instalment={(t) => quotationIvPayable(t, quotation, qVessels, discounts) / numInst}
      onApply={(n) => {
        setQ((p) => ({ ...p, ivPremiumAmount: n }))
        updateField('ivPremiumAmount', n)
      }}
    />
  )

  // Hull renewal: the previous IV premium beside each IV premium input
  const renderPreviousIv = (): React.JSX.Element | null =>
    showPrevious ? (
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: 'auto' }}>
        <label style={{ fontSize: '0.72rem', color: 'var(--danger)', whiteSpace: 'nowrap' }}>
          Previous:
        </label>
        <MoneyInput
          value={quotation.previousIvPremiumAmount}
          onChange={(val) => setQ((p) => ({ ...p, previousIvPremiumAmount: val || undefined }))}
          onBlur={(val) => updateField('previousIvPremiumAmount', val || null)}
          placeholder="—"
          aria-label="Previous IV premium"
          style={{ width: '120px', fontSize: '0.78rem', color: 'var(--danger)' }}
          showZero
        />
        {renderIvIncrease()}
      </div>
    ) : null

  // Single vessel: the premium (or the annual premium of a pro-rata quotation) from previous + %
  const renderMainIncrease = (annual: boolean): React.JSX.Element => (
    <IncreaseInput
      label="Premium"
      previous={quotation.previousPremiumAmount}
      current={annual ? quotation.annualPremiumAmount : quotation.premiumAmount}
      instalment={(t) => instPlain(annual ? computeProRata(t) : t)}
      onApply={(n) => {
        if (annual) {
          const proRata = computeProRata(n)
          setQ((p) => ({ ...p, annualPremiumAmount: n, premiumAmount: proRata || undefined }))
          updateField('annualPremiumAmount', n)
          updateField('premiumAmount', proRata || null)
        } else {
          setQ((p) => ({ ...p, premiumAmount: n }))
          updateField('premiumAmount', n)
        }
      }}
    />
  )

  // War with P&I excess: a section premium from its previous + % (instalments of both sections)
  const renderWarSectionIncrease = (
    v: QuotationVessel,
    section: 1 | 2,
    shown: number,
    other: number
  ): React.JSX.Element => (
    <IncreaseInput
      label={`Section ${section}`}
      previous={section === 1 ? v.previousSection1Premium : v.previousSection2Premium}
      current={shown}
      instalment={(t) => instFor(t + other, v)}
      onApply={(n) => {
        const field = section === 1 ? 'warSection1Premium' : 'warSection2Premium'
        setQVessels((prev) => prev.map((qv) => (qv.id === v.id ? { ...qv, [field]: n } : qv)))
        void window.api.updateQuotationVessel(v.id, { [field]: n })
      }}
    />
  )

  const updateVesselPremium = async (
    vesselId: string,
    amount: number | null,
    field: string = 'premiumAmount'
  ): Promise<void> => {
    await window.api.updateQuotationVessel(vesselId, {
      [field]: amount
    } as Partial<QuotationVessel>)
    setQVessels((prev) =>
      prev.map((v) => (v.id === vesselId ? { ...v, [field]: amount || undefined } : v))
    )
    if (field === 'premiumAmount') {
      // Sync total to quotation
      const newTotal = qVessels.reduce(
        (sum, v) => sum + (v.id === vesselId ? amount || 0 : v.premiumAmount || 0),
        0
      )
      setQ((p) => ({ ...p, premiumAmount: newTotal || undefined }))
      updateField('premiumAmount', newTotal || null)
    }
  }

  // Multi-vessel: every vessel with a previous premium priced at previous + the same %
  const [increaseAll, setIncreaseAll] = useState('')
  const applyIncreaseAll = async (): Promise<void> => {
    const pct = parsePercent(increaseAll)
    if (pct == null) return
    const priced = qVessels.filter((v) => (v.previousPremium || 0) > 0)
    const overwrite = priced.filter((v) => (v.premiumAmount || 0) > 0).length
    if (
      overwrite > 0 &&
      !(await confirmDialog(
        `Set the premium of ${priced.length} vessel${priced.length === 1 ? '' : 's'} to the previous premium ${formatPercent(pct)} %? The ${overwrite === 1 ? 'premium' : `${overwrite} premiums`} already typed will be replaced.`
      ))
    )
      return
    const updated = qVessels.map((v) =>
      (v.previousPremium || 0) > 0
        ? {
            ...v,
            premiumAmount: roundPremium(v.previousPremium! * (1 + pct / 100), (t) => instFor(t, v))
          }
        : v
    )
    setQVessels(updated)
    for (const v of updated)
      if ((v.previousPremium || 0) > 0)
        await window.api.updateQuotationVessel(v.id, { premiumAmount: v.premiumAmount })
    const total = updated.reduce((sum, v) => sum + (v.premiumAmount || 0), 0)
    setQ((p) => ({ ...p, premiumAmount: total || undefined }))
    updateField('premiumAmount', total || null)
    setIncreaseAll('')
  }

  const updateInstalment = async (
    index: number,
    field: 'daysFromInception' | 'instalmentNumber',
    value: number
  ): Promise<void> => {
    const updated = instalments.map((inst, i) => (i === index ? { ...inst, [field]: value } : inst))
    await window.api.setQuotationInstalments(
      quotation.id,
      updated.map((i) => ({
        instalmentNumber: i.instalmentNumber,
        daysFromInception: i.daysFromInception
      }))
    )
    setInstalments(updated)
  }

  // Per-alternative hull premium inputs — shared by single- and multi-vessel layouts.
  // Fleet quotes get a per-vessel breakdown under each alternative (matrix); the alternative
  // total is the sum of its vessels. Single-vessel quotes keep one input per alternative.
  const altColors = ['#00aac8', '#6464ff', '#ff64c8', '#ffb020', '#44cc88']
  const fmtAmt = (n: number): string =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const perVesselAlts = isMultiVessel && !hullAlternatives.some((a) => a.vesselScopeId)
  // Payable (after NCB/UPCC) for an arbitrary technical amount + vessel exclusion flags
  const payableFor = (tech: number, v: (typeof qVessels)[0]): number => {
    const nd = v.ncbExcluded ? 0 : ncbType === 'amount' ? ncbFixedAmt : (tech * vNcbPct(v)) / 100
    const an = tech - nd
    const ud = v.upccExcluded ? 0 : upccType === 'amount' ? upccFixedAmt : (an * vUpccPct(v)) / 100
    return applyExtraDiscounts(an - ud)
  }
  // Instalment amount (editor only): payable (or premium when no discount) ÷ number of instalments
  const numInst = quotation.numInstalments || 1
  const instFor = (tech: number, v: (typeof qVessels)[0]): number =>
    (hasDiscount ? payableFor(tech, v) : tech) / numInst
  // Payable (after NCB/UPCC + extra discounts) for a plain technical amount, no per-vessel exclusions.
  // Used for single-vessel alternative rows (P&I alternatives) where premium lives on each alternative.
  const payablePlain = (tech: number): number => {
    const nd = ncbType === 'amount' ? ncbFixedAmt : (tech * ncbPct) / 100
    const an = tech - nd
    const ud = upccType === 'amount' ? upccFixedAmt : (an * upccPct) / 100
    return applyExtraDiscounts(an - ud)
  }
  const instPlain = (tech: number): number => (hasDiscount ? payablePlain(tech) : tech) / numInst
  // One alternative of a fleet quote: a premium per vessel, then the alternative total
  // (hull and P&I / FD&D alternatives share this layout).
  const renderAltVesselCard = (
    altId: string,
    label: string,
    accentColor: string,
    onSave: (vesselId: string, amount: number | null) => void
  ): React.JSX.Element => {
    const altTotal = qVessels.reduce((s, v) => s + (altVesselPrems[`${altId}:${v.id}`] || 0), 0)
    const altPayable = qVessels.reduce(
      (s, v) => s + payableFor(altVesselPrems[`${altId}:${v.id}`] || 0, v),
      0
    )
    return (
      <div
        key={altId}
        style={{
          padding: '10px 14px',
          borderRadius: '8px',
          border: '1px solid var(--table-border)',
          borderLeft: `3px solid ${accentColor}`
        }}
      >
        <div
          style={{
            fontSize: '0.82rem',
            fontWeight: 700,
            color: accentColor,
            marginBottom: '8px'
          }}
        >
          {label}
        </div>
        {qVessels.map((v) => {
          const tech = altVesselPrems[`${altId}:${v.id}`] || 0
          return (
            <div
              key={v.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                marginBottom: '6px'
              }}
            >
              <span
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  minWidth: '160px',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {v.name || v.vesselLabel}
              </span>
              <MoneyInput
                value={altVesselPrems[`${altId}:${v.id}`] || null}
                onChange={(n) =>
                  setAltVesselPrems((prev) => ({
                    ...prev,
                    [`${altId}:${v.id}`]: n || 0
                  }))
                }
                onBlur={(n) => onSave(v.id, n || null)}
                placeholder={premiumLabel}
                aria-label={`${premiumLabel} ${v.name || v.vesselLabel}`}
                style={{ width: '160px', textAlign: 'right' }}
              />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {currency} p.a.
              </span>
              {hasDiscount && tech > 0 && (
                <span
                  style={{
                    fontSize: '0.76rem',
                    color: 'var(--accent-primary)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  payable {currency} {fmtAmt(payableFor(tech, v))}
                </span>
              )}
              {numInst > 1 && tech > 0 && (
                <span
                  style={{
                    fontSize: '0.76rem',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  · {numInst} × {currency} {fmtAmt(instFor(tech, v))}
                </span>
              )}
            </div>
          )
        })}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            borderTop: '1px solid var(--table-border)',
            paddingTop: '6px',
            marginTop: '2px'
          }}
        >
          <span style={{ fontSize: '0.8rem', fontWeight: 700, minWidth: '160px' }}>Total</span>
          <span
            style={{
              width: '160px',
              textAlign: 'right',
              fontWeight: 700,
              fontSize: '0.85rem'
            }}
          >
            {altTotal > 0 ? fmtAmt(altTotal) : '-'}
          </span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            {currency} p.a.
          </span>
          {hasDiscount && altTotal > 0 && (
            <span
              style={{
                fontSize: '0.76rem',
                fontWeight: 700,
                color: 'var(--accent-primary)',
                whiteSpace: 'nowrap'
              }}
            >
              payable {currency} {fmtAmt(altPayable)}
            </span>
          )}
          {numInst > 1 && altTotal > 0 && (
            <span
              style={{
                fontSize: '0.76rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap'
              }}
            >
              · {numInst} × {currency} {fmtAmt((hasDiscount ? altPayable : altTotal) / numInst)}
            </span>
          )}
        </div>
      </div>
    )
  }
  // A renewal of one vessel: last year's discounts and payable under the previous premium
  const lastYear = qVessels.length === 1 ? qVessels[0] : null
  const lastYearLine =
    lastYear &&
    (lastYear.previousNcbPercent != null || lastYear.previousUpccPercent != null) &&
    lastYear.previousPayable != null ? (
      <span
        title="Last year: premium before discounts, NCB / UPCC, payable"
        style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}
      >
        {lastYear.previousNcbPercent != null && `− NCB ${Number(lastYear.previousNcbPercent)}% `}
        {lastYear.previousUpccPercent != null && `− UPCC ${Number(lastYear.previousUpccPercent)}% `}
        = {fmtAmt(Number(lastYear.previousPayable))}
      </span>
    ) : null

  // Fleet P&I / FD&D with alternatives: a premium per vessel under each alternative
  const renderPiAltPremiums = (): React.JSX.Element => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
      {piAlternatives.map((alt, idx) =>
        renderAltVesselCard(
          alt.id,
          alt.label || `Alt ${idx + 1}`,
          altColors[idx % altColors.length],
          (vid, amt) => updatePIAltVesselPremium(alt.id, vid, amt)
        )
      )}
    </div>
  )
  const renderHullAltPremiums = (): React.JSX.Element => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
      {hullAlternatives.map((alt, idx) => {
        const clause = hullClauses.find((c) => c.id === alt.hullClauseId)
        const vessel = alt.vesselScopeId ? qVessels.find((v) => v.id === alt.vesselScopeId) : null
        const accentColor = altColors[idx % altColors.length]
        const label = vessel
          ? `${(vessel.name || vessel.vesselLabel).toUpperCase()}${clause ? ` (${clause.code})` : ''}`
          : `Alt ${idx + 1}${clause ? ` (${clause.code})` : ''}`
        if (perVesselAlts)
          return renderAltVesselCard(alt.id, label, accentColor, (vid, amt) =>
            updateAltVesselPremium(alt.id, vid, amt)
          )
        return (
          <div
            key={alt.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '8px',
              border: '1px solid var(--table-border)',
              borderLeft: `3px solid ${accentColor}`
            }}
          >
            <label
              style={{
                fontSize: '0.82rem',
                fontWeight: 600,
                color: accentColor,
                minWidth: '140px',
                whiteSpace: 'nowrap'
              }}
            >
              {label}
            </label>
            <MoneyInput
              value={alt.premiumAmount}
              onChange={(val) =>
                setHullAlternatives((prev) =>
                  prev.map((a) => (a.id === alt.id ? { ...a, premiumAmount: val || undefined } : a))
                )
              }
              onBlur={(val) => updateAlternativePremium(alt.id, val || null)}
              placeholder={premiumLabel}
              style={{ flex: 1, maxWidth: '200px' }}
            />
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {currency} p.a.
            </span>
            {hasDiscount && (alt.premiumAmount || 0) > 0 && (
              <span
                style={{
                  fontSize: '0.76rem',
                  color: 'var(--accent-primary)',
                  whiteSpace: 'nowrap'
                }}
              >
                payable {currency} {fmtAmt(payablePlain(alt.premiumAmount || 0))}
              </span>
            )}
            {numInst > 1 && (alt.premiumAmount || 0) > 0 && (
              <span
                style={{
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap'
                }}
              >
                · {numInst} × {currency} {fmtAmt(instPlain(alt.premiumAmount || 0))}
              </span>
            )}
          </div>
        )
      })}
      {quotation.ivEnabled && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)',
            flexWrap: 'wrap',
            rowGap: '6px'
          }}
        >
          <label
            style={{
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              minWidth: '140px'
            }}
          >
            Increased Value
          </label>
          <MoneyInput
            value={quotation.ivPremiumAmount}
            onChange={(val) => setQ((p) => ({ ...p, ivPremiumAmount: val || undefined }))}
            onBlur={(val) => updateField('ivPremiumAmount', val || null)}
            placeholder={premiumLabel}
            style={{ flex: 1, maxWidth: '200px' }}
          />
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            {currency} p.a.
          </span>
          {hasDiscount && ivTechnical > 0 && (
            <span
              style={{
                fontSize: '0.76rem',
                color: 'var(--accent-primary)',
                whiteSpace: 'nowrap'
              }}
            >
              payable {currency} {fmtAmt(ivPayable)}
            </span>
          )}
          {numInst > 1 && ivTechnical > 0 && (
            <span
              style={{
                fontSize: '0.76rem',
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap'
              }}
            >
              · {numInst} × {currency} {fmtAmt(ivPayable / numInst)}
            </span>
          )}
          {renderPreviousIv()}
        </div>
      )}
    </div>
  )

  return (
    <div>
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>
        {quotation.policyCover ? 'Discounts and terms' : 'Premium'}
      </h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        {quotation.policyCover
          ? 'Discounts, non-refundable terms and premium wordings. When a discount changes the premium, the app asks before it changes the policy.'
          : 'Configure premium amounts, discounts, instalments, and non-refundable terms.'}
      </p>

      {!quotation.isRenewal && !quotation.policyCover && alreadyInsured.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            marginBottom: '14px',
            borderRadius: '8px',
            border: '1px solid var(--warning)',
            fontSize: '0.82rem'
          }}
        >
          <span style={{ flex: 1 }}>
            {alreadyInsured.length === qVessels.length
              ? alreadyInsured.length === 1
                ? 'This vessel already has'
                : 'All vessels already have'
              : `${alreadyInsured.filter(Boolean).join(', ') || 'Some vessels'} already ${
                  alreadyInsured.length === 1 ? 'has' : 'have'
                }`}{' '}
            a {quotation.quotationTypeName || 'policy'} policy with us. This quotation is marked as
            new business, so the previous premium fields are hidden.
          </span>
          <button
            className="btn-secondary btn-sm"
            onClick={() => {
              setQ((p) => ({ ...p, isRenewal: true }))
              updateField('isRenewal', true)
            }}
          >
            Mark as renewal
          </button>
        </div>
      )}

      {/* The cover of a policy: the total is on the policy, only its split on the debit and credit
          advice is taken from here */}
      {quotation.policyCover && quotation.quotationTypeCode === 'H' && quotation.ivEnabled && (
        <div className="form-grid" style={{ marginBottom: '16px' }}>
          <Field
            label={`Increased Value premium (${currency})`}
            hint={`The part of the premium shown as Section B on the debit advice${
              isMultiVessel ? ', for all the vessels' : ''
            }${hasDiscount ? ', before the discounts' : ''}`}
          >
            <MoneyInput
              value={quotation.ivPremiumAmount}
              onChange={(val) => setQ((p) => ({ ...p, ivPremiumAmount: val || undefined }))}
              onBlur={(val) => updateField('ivPremiumAmount', val || null)}
            />
          </Field>
        </div>
      )}

      {quotation.policyCover && quotation.isProRata && (
        <div className="form-grid" style={{ marginBottom: '16px' }}>
          <Field
            label={`Premium for a full year (${currency})`}
            hint={`Shown as "Pro-rata ... per annum" on the debit advice${
              hasDiscount ? ', after the discounts' : ''
            }`}
          >
            <MoneyInput
              value={quotation.annualPremiumAmount}
              onChange={(val) => setQ((p) => ({ ...p, annualPremiumAmount: val || undefined }))}
              onBlur={(val) => updateField('annualPremiumAmount', val || null)}
            />
          </Field>
        </div>
      )}

      {/* Single vessel: premium inputs */}
      {!isMultiVessel && !quotation.policyCover && (
        <div style={{ marginBottom: '16px' }}>
          {/* P&I with multiple alternatives: per-alternative premium */}
          {isPiLike(quotation.quotationTypeCode) && piAlternatives.length > 1 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              {piAlternatives.map((alt, idx) => {
                const accentColor = ALT_COLORS[idx % ALT_COLORS.length]
                return (
                  <div
                    key={alt.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--table-border)',
                      borderLeft: `3px solid ${accentColor}`
                    }}
                  >
                    <label
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        color: accentColor,
                        minWidth: '140px',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {alt.label || `Alt ${idx + 1}`}
                    </label>
                    <MoneyInput
                      value={alt.premiumAmount}
                      onChange={(val) =>
                        setPiAlternatives((prev) =>
                          prev.map((a) =>
                            a.id === alt.id ? { ...a, premiumAmount: val || undefined } : a
                          )
                        )
                      }
                      onBlur={(val) => updatePIAlternativePremium(alt.id, val || null)}
                      placeholder={premiumLabel}
                      style={{ flex: 1, maxWidth: '200px' }}
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {currency} p.a.
                    </span>
                    {hasDiscount && (alt.premiumAmount || 0) > 0 && (
                      <span
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--accent-primary)',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        payable {currency} {fmtAmt(payablePlain(alt.premiumAmount || 0))}
                      </span>
                    )}
                    {numInst > 1 && (alt.premiumAmount || 0) > 0 && (
                      <span
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary)',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        · {numInst} × {currency} {fmtAmt(instPlain(alt.premiumAmount || 0))}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          ) : /* P&I with LOL alternatives (no full PI alternatives): per-LOL-option premium */
          isPiLike(quotation.quotationTypeCode) && lolOptions.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              {lolOptions.map((opt, idx) => {
                const accentColor = ALT_COLORS[idx % ALT_COLORS.length]
                return (
                  <div
                    key={opt.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--table-border)',
                      borderLeft: `3px solid ${accentColor}`
                    }}
                  >
                    <label
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        color: accentColor,
                        minWidth: '140px',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {opt.label || `Alternative ${idx + 1}`}
                      <span
                        style={{
                          fontWeight: 400,
                          color: 'var(--text-secondary)',
                          fontSize: '0.72rem',
                          marginLeft: '6px'
                        }}
                      >
                        ({opt.currency} {opt.amount?.toLocaleString()})
                      </span>
                    </label>
                    <MoneyInput
                      value={opt.premiumAmount}
                      onChange={(val) =>
                        setLolOptions((prev) =>
                          prev.map((o) =>
                            o.id === opt.id ? { ...o, premiumAmount: val ?? null } : o
                          )
                        )
                      }
                      onBlur={(val) =>
                        window.api.lolUpdateOption(opt.id, { premiumAmount: val ?? null })
                      }
                      placeholder={premiumLabel}
                      style={{ flex: 1, maxWidth: '200px' }}
                      showZero
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {opt.currency || currency} p.a.
                    </span>
                  </div>
                )
              })}
            </div>
          ) : /* Hull with multiple alternatives or per-vessel mode: per-alternative/vessel premium */
          hullMultiAlt ? (
            renderHullAltPremiums()
          ) : valueOptions.length > 0 ? (
            /* Value options replace Section A — each option has its own premium */
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              {valueOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--table-border)'
                  }}
                >
                  <label
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      minWidth: '140px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {opt.label || `Option ${idx + 1}`}
                    <span
                      style={{
                        fontWeight: 400,
                        color: 'var(--text-secondary)',
                        fontSize: '0.72rem',
                        marginLeft: '6px'
                      }}
                    >
                      ({opt.currency} {opt.amount?.toLocaleString()})
                    </span>
                  </label>
                  <MoneyInput
                    value={opt.premiumAmount}
                    onChange={(val) =>
                      setValueOptions((prev) =>
                        prev.map((o) =>
                          o.id === opt.id ? { ...o, premiumAmount: val ?? null } : o
                        )
                      )
                    }
                    onBlur={(val) =>
                      window.api.hullUpdateAgreedValueOption(opt.id, { premiumAmount: val ?? null })
                    }
                    placeholder="Premium"
                    style={{ flex: 1, maxWidth: '200px' }}
                    showZero
                  />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {opt.currency || currency} p.a.
                  </span>
                </div>
              ))}
              {quotation.quotationTypeCode === 'H' && quotation.ivEnabled && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--table-border)',
                    flexWrap: 'wrap',
                    rowGap: '6px'
                  }}
                >
                  <label
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      minWidth: '140px'
                    }}
                  >
                    Section B (IV)
                  </label>
                  <MoneyInput
                    value={quotation.ivPremiumAmount}
                    onChange={(val) => setQ((p) => ({ ...p, ivPremiumAmount: val || undefined }))}
                    onBlur={(val) => updateField('ivPremiumAmount', val || null)}
                    placeholder="Amount"
                    style={{ flex: 1, maxWidth: '200px' }}
                  />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {currency} p.a.
                  </span>
                  {renderPreviousIv()}
                </div>
              )}
            </div>
          ) : /* War with P&I Excess: per-vessel Section 1 + Section 2 premiums */
          quotation.quotationTypeCode === 'W' && quotation.warExcessEnabled ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              {qVessels.map((v) => {
                const vName = (v.name || v.vesselLabel).toUpperCase()
                const s1Rate = quotation.premiumRate ?? warSettings?.defaultRate ?? 0
                const s2Rate = quotation.warExcessRate ?? warSettings?.defaultExcessRate ?? 0
                const s1Amount = v.agreedValue || quotation.agreedValue || 0
                const s2Amount = v.warExcessAmount ?? quotation.warExcessAmount ?? 0
                const s1Prem =
                  v.warSection1Premium ?? Math.round(((s1Amount * s1Rate) / 100) * 100) / 100
                const s2Prem = v.warSection2Premium ?? warSection2(s2Amount, s1Amount, s2Rate)
                return (
                  <div
                    key={v.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--table-border)'
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '8px' }}>
                      {vName}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: '10px',
                        alignItems: 'center',
                        marginBottom: '6px'
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                          minWidth: '80px'
                        }}
                      >
                        Section 1:
                      </span>
                      <MoneyInput
                        value={v.warSection1Premium ?? (s1Prem || undefined)}
                        onChange={(val) =>
                          setQVessels((prev) =>
                            prev.map((qv) =>
                              qv.id === v.id ? { ...qv, warSection1Premium: val || undefined } : qv
                            )
                          )
                        }
                        onBlur={(val) =>
                          window.api.updateQuotationVessel(v.id, {
                            warSection1Premium: val || null
                          })
                        }
                        placeholder={`Auto: ${s1Prem.toLocaleString()}`}
                        style={{ width: '140px', fontSize: '0.85rem', textAlign: 'right' }}
                        showZero
                      />
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {currency} p.a.
                      </span>
                      {v.previousSection1Premium != null && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--danger)' }}>
                          Previous: {currency}{' '}
                          {v.previousSection1Premium.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                          })}
                        </span>
                      )}
                      {v.previousSection1Premium != null &&
                        renderWarSectionIncrease(v, 1, s1Prem, s2Prem)}
                    </div>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                          minWidth: '80px'
                        }}
                      >
                        Section 2:
                      </span>
                      <MoneyInput
                        value={v.warSection2Premium ?? (s2Prem || undefined)}
                        onChange={(val) =>
                          setQVessels((prev) =>
                            prev.map((qv) =>
                              qv.id === v.id ? { ...qv, warSection2Premium: val || undefined } : qv
                            )
                          )
                        }
                        onBlur={(val) =>
                          window.api.updateQuotationVessel(v.id, {
                            warSection2Premium: val || null
                          })
                        }
                        placeholder={`Auto: ${s2Prem.toLocaleString()}`}
                        style={{ width: '140px', fontSize: '0.85rem', textAlign: 'right' }}
                        showZero
                      />
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {currency} p.a.
                      </span>
                      {v.previousSection2Premium != null && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--danger)' }}>
                          Previous: {currency}{' '}
                          {v.previousSection2Premium.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                          })}
                        </span>
                      )}
                      {v.previousSection2Premium != null &&
                        renderWarSectionIncrease(v, 2, s2Prem, s1Prem)}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : quotation.quotationTypeCode === 'C' ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--table-border)'
                }}
              >
                <label
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    minWidth: '80px'
                  }}
                >
                  Rate (%)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={quotation.premiumRate ?? ''}
                  onChange={(e) => {
                    const rate = parseFloat(e.target.value) || undefined
                    const insVal = quotation.insuredValueAmount || 0
                    const calcPrem =
                      rate && insVal ? Math.round(((insVal * rate) / 100) * 100) / 100 : undefined
                    setQ((p) => ({ ...p, premiumRate: rate, premiumAmount: calcPrem }))
                  }}
                  onBlur={(e) => {
                    const rate = parseFloat(e.target.value) || null
                    updateField('premiumRate', rate)
                    const insVal = quotation.insuredValueAmount || 0
                    const calcPrem =
                      rate && insVal ? Math.round(((insVal * rate) / 100) * 100) / 100 : null
                    updateField('premiumAmount', calcPrem)
                  }}
                  placeholder="e.g. 0.15"
                  style={{ flex: 1, maxWidth: '140px' }}
                />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', opacity: 0.6 }}>
                  %
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--table-border)'
                }}
              >
                <label
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    minWidth: '80px'
                  }}
                >
                  Premium
                </label>
                <MoneyInput
                  value={quotation.premiumAmount}
                  onChange={(val) => setQ((p) => ({ ...p, premiumAmount: val || undefined }))}
                  onBlur={(val) => updateField('premiumAmount', val || null)}
                  placeholder="Calculated from rate"
                  style={{ flex: 1, maxWidth: '200px' }}
                />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {currency}
                </span>
                {quotation.insuredValueAmount && quotation.premiumRate ? (
                  <span
                    style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', opacity: 0.7 }}
                  >
                    ({quotation.premiumRate}% of {currency}{' '}
                    {quotation.insuredValueAmount.toLocaleString()})
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '14px'
              }}
            >
              {quotation.isProRata ? (
                <>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--table-border)',
                      flexWrap: 'wrap',
                      rowGap: '6px'
                    }}
                  >
                    <label
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        minWidth: '140px'
                      }}
                    >
                      Annual Premium
                    </label>
                    <MoneyInput
                      value={quotation.annualPremiumAmount}
                      onChange={(val) => {
                        const annual = val || undefined
                        const proRata = annual ? computeProRata(annual) : undefined
                        setQ((p) => ({ ...p, annualPremiumAmount: annual, premiumAmount: proRata }))
                      }}
                      onBlur={(val) => {
                        const annual = val || null
                        updateField('annualPremiumAmount', annual)
                        const proRata = annual ? computeProRata(annual) : null
                        updateField('premiumAmount', proRata)
                      }}
                      placeholder="Full year amount"
                      style={{ flex: 1, maxWidth: '200px' }}
                      showZero
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {currency} p.a.
                    </span>
                    {showPrevious && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          marginLeft: 'auto'
                        }}
                      >
                        <label
                          style={{
                            fontSize: '0.72rem',
                            color: 'var(--danger)',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          Previous:
                        </label>
                        <MoneyInput
                          value={quotation.previousPremiumAmount}
                          onChange={(val) =>
                            setQ((p) => ({ ...p, previousPremiumAmount: val || undefined }))
                          }
                          onBlur={(val) => updateField('previousPremiumAmount', val || null)}
                          placeholder="—"
                          style={{ width: '120px', fontSize: '0.78rem', color: 'var(--danger)' }}
                          showZero
                        />
                        {lastYearLine}
                        {renderMainIncrease(true)}
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--table-border)',
                      background: 'rgba(var(--accent-primary-rgb), 0.04)'
                    }}
                  >
                    <label
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        minWidth: '140px'
                      }}
                    >
                      Pro-Rata Premium
                    </label>
                    <MoneyInput
                      value={quotation.premiumAmount}
                      onChange={(val) => setQ((p) => ({ ...p, premiumAmount: val || undefined }))}
                      onBlur={(val) => updateField('premiumAmount', val || null)}
                      placeholder="Calculated"
                      style={{ flex: 1, maxWidth: '200px' }}
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {currency}
                    </span>
                    <span
                      style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', opacity: 0.7 }}
                    >
                      ({proRataMonths} months)
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Period (months):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={quotation.proRataMonths ?? ''}
                      onChange={(e) => {
                        const m = parseFloat(e.target.value) || undefined
                        setQ((p) => ({ ...p, proRataMonths: m }))
                      }}
                      onBlur={(e) => {
                        const m = parseFloat(e.target.value) || null
                        updateField('proRataMonths', m)
                        if (m && quotation.annualPremiumAmount) {
                          const proRata =
                            Math.round((quotation.annualPremiumAmount / 12) * m * 100) / 100
                          setQ((p) => ({ ...p, premiumAmount: proRata }))
                          updateField('premiumAmount', proRata)
                        }
                      }}
                      style={{ width: '70px', padding: '4px 8px', fontSize: '0.82rem' }}
                    />
                    <button
                      onClick={() => {
                        // Back to an annual premium: restore the full-year amount (the field shows "p.a."),
                        // otherwise the pro-rata figure would be quoted as if it were annual
                        const annual = quotation.annualPremiumAmount
                        setQ((p) => ({
                          ...p,
                          isProRata: false,
                          ...(annual ? { premiumAmount: annual } : {})
                        }))
                        updateField('isProRata', false)
                        if (annual) updateField('premiumAmount', annual)
                      }}
                      style={{
                        fontSize: '0.72rem',
                        color: 'var(--danger)',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        textDecoration: 'underline'
                      }}
                    >
                      Disable pro-rata
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="table-wrap" style={{ maxWidth: '760px' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th></th>
                          <th className="num">
                            {premiumLabel} ({currency} p.a.)
                          </th>
                          {showPrevious && (
                            <th className="num" style={{ color: 'var(--danger)' }}>
                              Previous
                            </th>
                          )}
                          {showPrevious && <th className="num">Increase</th>}
                          {(hasDiscount || numInst > 1) && (
                            <th className="num">
                              {hasDiscount ? `Payable (${currency})` : 'Instalments'}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {quotation.quotationTypeCode === 'H' && quotation.ivEnabled
                              ? 'Section A (H&M)'
                              : quotation.quotationTypeCode === 'H'
                                ? 'H&M'
                                : premiumLabel}
                          </td>
                          <td className="num">
                            <MoneyInput
                              value={quotation.premiumAmount}
                              onChange={(val) =>
                                setQ((p) => ({ ...p, premiumAmount: val || undefined }))
                              }
                              onBlur={(val) => updateField('premiumAmount', val || null)}
                              placeholder="Amount"
                              aria-label={premiumLabel}
                              style={{ width: '140px', padding: '3px 6px', textAlign: 'right' }}
                            />
                          </td>
                          {showPrevious && (
                            <td className="num">
                              <MoneyInput
                                value={quotation.previousPremiumAmount}
                                onChange={(val) =>
                                  setQ((p) => ({ ...p, previousPremiumAmount: val || undefined }))
                                }
                                onBlur={(val) => updateField('previousPremiumAmount', val || null)}
                                placeholder="—"
                                aria-label="Previous premium"
                                style={{
                                  width: '110px',
                                  padding: '3px 6px',
                                  textAlign: 'right',
                                  fontSize: '0.78rem',
                                  color: 'var(--danger)'
                                }}
                                showZero
                              />
                              {lastYearLine && (
                                <div style={{ marginTop: '2px' }}>{lastYearLine}</div>
                              )}
                            </td>
                          )}
                          {showPrevious && <td className="num">{renderMainIncrease(false)}</td>}
                          {(hasDiscount || numInst > 1) &&
                            payCell(
                              hasDiscount ? payablePremium : quotation.premiumAmount || 0,
                              quotation.premiumAmount || 0
                            )}
                        </tr>
                        {quotation.quotationTypeCode === 'H' && quotation.ivEnabled && (
                          <tr>
                            <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                              Section B (IV)
                            </td>
                            <td className="num">
                              <MoneyInput
                                value={quotation.ivPremiumAmount}
                                onChange={(val) =>
                                  setQ((p) => ({ ...p, ivPremiumAmount: val || undefined }))
                                }
                                onBlur={(val) => updateField('ivPremiumAmount', val || null)}
                                placeholder="Amount"
                                aria-label="IV premium"
                                style={{ width: '140px', padding: '3px 6px', textAlign: 'right' }}
                              />
                            </td>
                            {showPrevious && (
                              <td className="num">
                                <MoneyInput
                                  value={quotation.previousIvPremiumAmount}
                                  onChange={(val) =>
                                    setQ((p) => ({
                                      ...p,
                                      previousIvPremiumAmount: val || undefined
                                    }))
                                  }
                                  onBlur={(val) =>
                                    updateField('previousIvPremiumAmount', val || null)
                                  }
                                  placeholder="—"
                                  aria-label="Previous IV premium"
                                  style={{
                                    width: '110px',
                                    padding: '3px 6px',
                                    textAlign: 'right',
                                    fontSize: '0.78rem',
                                    color: 'var(--danger)'
                                  }}
                                  showZero
                                />
                              </td>
                            )}
                            {showPrevious && <td className="num">{renderIvIncrease()}</td>}
                            {(hasDiscount || numInst > 1) && payCell(ivPayable, ivTechnical)}
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <button
                    onClick={() => {
                      // The current premium is annual — keep it as the annual figure and charge the pro-rata share
                      const months = parsePeriodMonths(quotation.periodText) || null
                      const annual =
                        quotation.annualPremiumAmount || quotation.premiumAmount || null
                      const proRata =
                        annual && months
                          ? Math.round((annual / 12) * months * 100) / 100
                          : (quotation.premiumAmount ?? null)
                      setQ((p) => ({
                        ...p,
                        isProRata: true,
                        proRataMonths: months || undefined,
                        annualPremiumAmount: annual || undefined,
                        premiumAmount: proRata || undefined
                      }))
                      updateField('isProRata', true)
                      updateField('proRataMonths', months)
                      if (annual) updateField('annualPremiumAmount', annual)
                      updateField('premiumAmount', proRata)
                    }}
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--accent-primary)',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      alignSelf: 'flex-start'
                    }}
                  >
                    Enable pro-rata premium
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Instalments */}
      {!quotation.policyCover && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)',
            marginBottom: '16px'
          }}
        >
          <label
            style={{
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              minWidth: '140px'
            }}
          >
            Instalments
          </label>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={quotation.numInstalments ?? ''}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, '')
              if (raw === '') {
                setQ((p) => ({ ...p, numInstalments: undefined }))
                return
              }
              const v = Math.max(1, Math.min(12, parseInt(raw) || 1))
              setQ((p) => ({ ...p, numInstalments: v }))
            }}
            onBlur={(e) => {
              const v = Math.max(1, Math.min(12, parseInt(e.target.value) || 1))
              setQ((p) => ({ ...p, numInstalments: v }))
              updateField('numInstalments', v)
              handleSaveInstalments(v)
            }}
            style={{ width: '80px' }}
          />
        </div>
      )}

      {/* Instalment Schedule (right after count) */}
      {!quotation.policyCover && instalments.length > 0 && (
        <div
          style={{
            marginBottom: '16px',
            padding: '14px 18px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)'
          }}
        >
          <h4 style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Instalment Schedule</h4>
          {instalments.map((inst, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                gap: '10px',
                alignItems: 'center',
                marginBottom: '6px',
                flexWrap: 'wrap'
              }}
            >
              <span style={{ fontSize: '0.82rem', fontWeight: 600, width: '30px' }}>
                #{inst.instalmentNumber}
              </span>
              <input
                type="number"
                value={inst.daysFromInception}
                onChange={(e) =>
                  updateInstalment(i, 'daysFromInception', parseInt(e.target.value) || 0)
                }
                style={{ width: '80px', padding: '4px 6px' }}
              />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                days from inception
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Multi-vessel, or the cover of a policy (the split on the debit advice): war excess
          per-vessel Section 1 + Section 2 */}
      {(quotation.policyCover ? !quotation.warSection2Only : isMultiVessel) &&
        quotation.quotationTypeCode === 'W' &&
        quotation.warExcessEnabled && (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}
          >
            {quotation.policyCover && (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                How the premium is divided on the debit advice
              </span>
            )}
            {qVessels.map((v) => {
              const vName = (v.name || v.vesselLabel).toUpperCase()
              const s1Rate = quotation.premiumRate ?? warSettings?.defaultRate ?? 0
              const s2Rate = quotation.warExcessRate ?? warSettings?.defaultExcessRate ?? 0
              const s1Amount = v.agreedValue || quotation.agreedValue || 0
              const s2Amount = v.warExcessAmount ?? quotation.warExcessAmount ?? 0
              const s1Prem =
                v.warSection1Premium ?? Math.round(((s1Amount * s1Rate) / 100) * 100) / 100
              const s2Prem = v.warSection2Premium ?? warSection2(s2Amount, s1Amount, s2Rate)
              return (
                <div
                  key={v.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--table-border)'
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '8px' }}>
                    {vName}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: '10px',
                      alignItems: 'center',
                      marginBottom: '6px'
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary)',
                        minWidth: '80px'
                      }}
                    >
                      Section 1:
                    </span>
                    <MoneyInput
                      value={v.warSection1Premium ?? (s1Prem || undefined)}
                      onChange={(val) =>
                        setQVessels((prev) =>
                          prev.map((qv) =>
                            qv.id === v.id ? { ...qv, warSection1Premium: val || undefined } : qv
                          )
                        )
                      }
                      onBlur={(val) =>
                        window.api.updateQuotationVessel(v.id, {
                          warSection1Premium: val || null
                        })
                      }
                      placeholder={`Auto: ${s1Prem.toLocaleString()}`}
                      style={{ width: '140px', fontSize: '0.85rem', textAlign: 'right' }}
                      showZero
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {currency} p.a.
                    </span>
                    {v.previousSection1Premium != null && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--danger)' }}>
                        Previous: {currency}{' '}
                        {v.previousSection1Premium.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    )}
                    {v.previousSection1Premium != null &&
                      renderWarSectionIncrease(v, 1, s1Prem, s2Prem)}
                  </div>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary)',
                        minWidth: '80px'
                      }}
                    >
                      Section 2:
                    </span>
                    <MoneyInput
                      value={v.warSection2Premium ?? (s2Prem || undefined)}
                      onChange={(val) =>
                        setQVessels((prev) =>
                          prev.map((qv) =>
                            qv.id === v.id ? { ...qv, warSection2Premium: val || undefined } : qv
                          )
                        )
                      }
                      onBlur={(val) =>
                        window.api.updateQuotationVessel(v.id, {
                          warSection2Premium: val || null
                        })
                      }
                      placeholder={`Auto: ${s2Prem.toLocaleString()}`}
                      style={{ width: '140px', fontSize: '0.85rem', textAlign: 'right' }}
                      showZero
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {currency} p.a.
                    </span>
                    {v.previousSection2Premium != null && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--danger)' }}>
                        Previous: {currency}{' '}
                        {v.previousSection2Premium.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    )}
                    {v.previousSection2Premium != null &&
                      renderWarSectionIncrease(v, 2, s2Prem, s1Prem)}
                  </div>
                </div>
              )
            })}
          </div>
        )}

      {/* Multi-vessel hull with alternatives: per-alternative premium (not per vessel) */}
      {!quotation.policyCover && isMultiVessel && hullMultiAlt && renderHullAltPremiums()}

      {/* Multi-vessel P&I / FD&D with alternatives: per vessel under each alternative */}
      {!quotation.policyCover && isMultiVessel && piMultiAlt && renderPiAltPremiums()}

      {/* Multi-vessel: per-vessel premium table (standard, non-war-excess, non-hull-alternatives) */}
      {!quotation.policyCover &&
        isMultiVessel &&
        !hullMultiAlt &&
        !piMultiAlt &&
        !(quotation.quotationTypeCode === 'W' && quotation.warExcessEnabled) &&
        (() => {
          return (
            <>
              {showVesselPrevious && qVessels.some((v) => (v.previousPremium || 0) > 0) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '8px',
                    fontSize: '0.8rem'
                  }}
                >
                  <label htmlFor="increase-all" style={{ color: 'var(--text-secondary)' }}>
                    Increase all vessels by
                  </label>
                  <input
                    id="increase-all"
                    type="text"
                    inputMode="decimal"
                    value={increaseAll}
                    onChange={(e) => setIncreaseAll(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void applyIncreaseAll()
                    }}
                    placeholder="e.g. 5"
                    style={{ width: '70px', padding: '3px 6px', textAlign: 'right' }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>%</span>
                  <button
                    className="btn-secondary btn-sm"
                    disabled={parsePercent(increaseAll) == null}
                    title={
                      parsePercent(increaseAll) == null ? 'Type the percentage first' : undefined
                    }
                    onClick={() => void applyIncreaseAll()}
                  >
                    Apply
                  </button>
                </div>
              )}
              <div className="table-wrap" style={{ marginBottom: '16px', maxWidth: '760px' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Vessel</th>
                      <th className="num">
                        {premiumLabel} ({currency})
                      </th>
                      {showVesselPrevious && (
                        <th className="num" style={{ color: 'var(--danger)' }}>
                          Previous
                        </th>
                      )}
                      {showVesselPrevious && <th className="num">Increase</th>}
                      {hasDiscount && <th className="num">Payable ({currency})</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {qVessels.map((v) => {
                      const vPrem = v.premiumAmount || 0
                      const vPayable = vesselPayable(v)
                      const toggleExclusion = async (
                        field: 'ncbExcluded' | 'upccExcluded'
                      ): Promise<void> => {
                        const newVal = !v[field]
                        setQVessels((prev) =>
                          prev.map((pv) => (pv.id === v.id ? { ...pv, [field]: newVal } : pv))
                        )
                        await window.api.updateQuotationVessel(v.id, {
                          [field]: newVal
                        } as Partial<QuotationVessel>)
                      }
                      return (
                        <tr key={v.id}>
                          <td
                            style={{
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {v.name || v.vesselLabel}
                          </td>
                          <td className="num">
                            <MoneyInput
                              value={v.premiumAmount}
                              onChange={(val) =>
                                setQVessels((prev) =>
                                  prev.map((pv) =>
                                    pv.id === v.id ? { ...pv, premiumAmount: val || undefined } : pv
                                  )
                                )
                              }
                              onBlur={(val) => updateVesselPremium(v.id, val || null)}
                              style={{ width: '130px', padding: '3px 6px', textAlign: 'right' }}
                            />
                            {numInst > 1 && vPrem > 0 && !hasDiscount && (
                              <div
                                style={{
                                  fontSize: '0.7rem',
                                  color: 'var(--text-secondary)',
                                  marginTop: '2px'
                                }}
                              >
                                {numInst} × {currency} {fmtAmt(vPrem / numInst)}
                              </div>
                            )}
                          </td>
                          {showVesselPrevious && (
                            <td className="num">
                              <MoneyInput
                                value={v.previousPremium}
                                onChange={(val) =>
                                  setQVessels((prev) =>
                                    prev.map((pv) =>
                                      pv.id === v.id
                                        ? { ...pv, previousPremium: val || undefined }
                                        : pv
                                    )
                                  )
                                }
                                onBlur={(val) =>
                                  updateVesselPremium(v.id, val || null, 'previousPremium')
                                }
                                placeholder="—"
                                style={{
                                  width: '100px',
                                  padding: '3px 6px',
                                  textAlign: 'right',
                                  fontSize: '0.78rem',
                                  color: 'var(--danger)'
                                }}
                                showZero
                              />
                              {/* A renewal: last year's discounts and payable (office view only) */}
                              {(v.previousNcbPercent != null || v.previousUpccPercent != null) &&
                                v.previousPayable != null && (
                                  <div
                                    title="Last year: premium before discounts, NCB / UPCC, payable"
                                    style={{
                                      fontSize: '0.7rem',
                                      color: 'var(--text-secondary)',
                                      marginTop: '2px',
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    {v.previousNcbPercent != null &&
                                      `− NCB ${Number(v.previousNcbPercent)}% `}
                                    {v.previousUpccPercent != null &&
                                      `− UPCC ${Number(v.previousUpccPercent)}% `}
                                    = {fmtAmt(Number(v.previousPayable))}
                                  </div>
                                )}
                            </td>
                          )}
                          {showVesselPrevious && (
                            <td className="num">
                              <IncreaseInput
                                label={v.name || v.vesselLabel}
                                previous={v.previousPremium}
                                current={v.premiumAmount}
                                instalment={(t) => instFor(t, v)}
                                onApply={(n) => {
                                  setQVessels((prev) =>
                                    prev.map((pv) =>
                                      pv.id === v.id ? { ...pv, premiumAmount: n } : pv
                                    )
                                  )
                                  void updateVesselPremium(v.id, n)
                                }}
                              />
                            </td>
                          )}
                          {hasDiscount && (
                            <td className="num">
                              {/* Payable on the first line, the vessel's NCB / UPCC under it */}
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  justifyContent: 'flex-end',
                                  columnGap: '6px',
                                  rowGap: '2px'
                                }}
                              >
                                <span
                                  style={{
                                    flexBasis: '100%',
                                    textAlign: 'right',
                                    color:
                                      (v.ncbExcluded && quotation.ncbEnabled) ||
                                      (v.upccExcluded && quotation.upccEnabled)
                                        ? 'var(--text-secondary)'
                                        : 'var(--text-secondary)',
                                    fontStyle:
                                      (v.ncbExcluded && quotation.ncbEnabled) ||
                                      (v.upccExcluded && quotation.upccEnabled)
                                        ? 'italic'
                                        : 'normal'
                                  }}
                                >
                                  {vPrem > 0
                                    ? vPayable.toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2
                                      })
                                    : '-'}
                                </span>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {quotation.ncbEnabled && (
                                    <label
                                      title={
                                        v.ncbExcluded
                                          ? 'NCB excluded — click to include'
                                          : 'NCB applied — click to exclude'
                                      }
                                      style={{
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '2px',
                                        fontSize: '0.7rem',
                                        color: v.ncbExcluded
                                          ? 'var(--danger)'
                                          : 'var(--accent-primary)',
                                        fontWeight: 600,
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={!v.ncbExcluded}
                                        onChange={() => toggleExclusion('ncbExcluded')}
                                        style={{
                                          width: '13px',
                                          height: '13px',
                                          accentColor: 'var(--accent-primary)'
                                        }}
                                      />
                                      NCB
                                    </label>
                                  )}
                                  {quotation.ncbEnabled &&
                                    ncbType === 'percentage' &&
                                    !v.ncbExcluded && (
                                      // This vessel's own NCB rate; empty = the quotation's rate
                                      <>
                                        <input
                                          key={`${v.id}:ncb:${v.ncbPercent ?? ''}`}
                                          type="number"
                                          step="any"
                                          defaultValue={v.ncbPercent ?? ''}
                                          placeholder={`${quotation.ncbDiscountPercent ?? 0}`}
                                          title="NCB rate for this vessel (%). Leave empty to use the quotation's rate"
                                          aria-label={`NCB rate for ${v.name || v.vesselLabel}`}
                                          onBlur={async (e) => {
                                            const raw = e.target.value.trim()
                                            const val = raw === '' ? null : parseFloat(raw)
                                            if (val != null && (isNaN(val) || val < 0 || val > 100))
                                              return
                                            if (val === (v.ncbPercent ?? null)) return
                                            setQVessels((prev) =>
                                              prev.map((pv) =>
                                                pv.id === v.id ? { ...pv, ncbPercent: val } : pv
                                              )
                                            )
                                            await window.api.updateQuotationVessel(v.id, {
                                              ncbPercent: val
                                            })
                                          }}
                                          style={{
                                            width: '52px',
                                            padding: '2px 4px',
                                            fontSize: '0.72rem',
                                            textAlign: 'right'
                                          }}
                                        />
                                        <span
                                          style={{
                                            fontSize: '0.7rem',
                                            color: 'var(--text-secondary)'
                                          }}
                                        >
                                          %
                                        </span>
                                      </>
                                    )}
                                </span>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {quotation.upccEnabled && (
                                    <label
                                      title={
                                        v.upccExcluded
                                          ? 'UPCC excluded — click to include'
                                          : 'UPCC applied — click to exclude'
                                      }
                                      style={{
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '2px',
                                        fontSize: '0.7rem',
                                        color: v.upccExcluded
                                          ? 'var(--danger)'
                                          : 'var(--accent-primary)',
                                        fontWeight: 600,
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={!v.upccExcluded}
                                        onChange={() => toggleExclusion('upccExcluded')}
                                        style={{
                                          width: '13px',
                                          height: '13px',
                                          accentColor: 'var(--accent-primary)'
                                        }}
                                      />
                                      UPCC
                                    </label>
                                  )}
                                  {quotation.upccEnabled &&
                                    upccType === 'percentage' &&
                                    !v.upccExcluded && (
                                      // This vessel's own UPCC rate; empty = the quotation's rate
                                      <input
                                        key={`${v.id}:${v.upccPercent ?? ''}`}
                                        type="number"
                                        step="any"
                                        defaultValue={v.upccPercent ?? ''}
                                        placeholder={`${quotation.upccDiscountPercent ?? 0}`}
                                        title="UPCC rate for this vessel (%). Leave empty to use the quotation's rate"
                                        onBlur={async (e) => {
                                          const raw = e.target.value.trim()
                                          const val = raw === '' ? null : parseFloat(raw)
                                          if (val != null && (isNaN(val) || val < 0 || val > 100))
                                            return
                                          if (val === (v.upccPercent ?? null)) return
                                          setQVessels((prev) =>
                                            prev.map((pv) =>
                                              pv.id === v.id ? { ...pv, upccPercent: val } : pv
                                            )
                                          )
                                          await window.api.updateQuotationVessel(v.id, {
                                            upccPercent: val
                                          })
                                        }}
                                        style={{
                                          width: '52px',
                                          padding: '2px 4px',
                                          fontSize: '0.72rem',
                                          textAlign: 'right'
                                        }}
                                      />
                                    )}
                                  {quotation.upccEnabled &&
                                    upccType === 'percentage' &&
                                    !v.upccExcluded && (
                                      <span
                                        style={{
                                          fontSize: '0.7rem',
                                          color: 'var(--text-secondary)'
                                        }}
                                      >
                                        %
                                      </span>
                                    )}
                                </span>
                              </div>
                              {numInst > 1 && vPrem > 0 && (
                                <div
                                  style={{
                                    fontSize: '0.7rem',
                                    color: 'var(--text-secondary)',
                                    marginTop: '2px'
                                  }}
                                >
                                  {numInst} × {currency} {fmtAmt(vPayable / numInst)}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                    <tr style={{ fontWeight: 600, background: 'var(--table-header-bg)' }}>
                      <td>Total</td>
                      <td className="num">
                        {technicalPremium > 0
                          ? technicalPremium.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })
                          : '-'}
                      </td>
                      {showVesselPrevious && (
                        <td className="num" style={{ color: 'var(--danger)' }}>
                          {(() => {
                            const tp = qVessels.reduce((s, v) => s + (v.previousPremium || 0), 0)
                            return tp > 0
                              ? tp.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2
                                })
                              : ''
                          })()}
                        </td>
                      )}
                      {showVesselPrevious && (
                        <td className="num" style={{ fontSize: '0.76rem' }}>
                          {(() => {
                            // The fleet's increase, over the vessels that have both premiums
                            const both = qVessels.filter(
                              (v) => (v.previousPremium || 0) > 0 && (v.premiumAmount || 0) > 0
                            )
                            const p = increasePercent(
                              both.reduce((s, v) => s + (v.previousPremium || 0), 0),
                              both.reduce((s, v) => s + (v.premiumAmount || 0), 0)
                            )
                            return p != null ? `${formatPercent(p)} %` : ''
                          })()}
                        </td>
                      )}
                      {hasDiscount && (
                        <td className="num">
                          {technicalPremium > 0
                            ? payablePremium.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2
                              })
                            : '-'}
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
                {/* Instalments input is above — no duplicate here */}
              </div>
            </>
          )
        })()}

      {/* Payable Premium summary (single vessel, or multi-vessel hull with fleet-total alternatives).
                Suppressed for the per-vessel matrix, which already shows payable inline. */}
      {!quotation.policyCover &&
        (!isMultiVessel || (hullMultiAlt && !perVesselAlts)) &&
        hasDiscount &&
        (technicalPremium > 0 ||
          (piMultiAlt && piAlternatives.some((a) => (a.premiumAmount || 0) > 0))) &&
        (() => {
          const computePayable = (tech: number): number => {
            const nd = ncbType === 'amount' ? ncbFixedAmt : (tech * ncbPct) / 100
            const an = tech - nd
            const ud = upccType === 'amount' ? upccFixedAmt : (an * upccPct) / 100
            return applyExtraDiscounts(an - ud)
          }
          const discountLabel = [
            quotation.ncbEnabled
              ? ncbType === 'amount'
                ? `NCB ${currency} ${ncbFixedAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                : `NCB ${ncbPct}%`
              : '',
            quotation.upccEnabled
              ? upccType === 'amount'
                ? `UPCC ${currency} ${upccFixedAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                : `UPCC ${upccPct}%`
              : '',
            ...deducted.map((d) =>
              d.discountType === 'amount'
                ? `${d.label || 'Discount'} ${currency} ${(d.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                : `${d.label || 'Discount'} ${d.percent || 0}%`
            )
          ]
            .filter(Boolean)
            .join(' + ')
          const anyMultiAlt = hullMultiAlt || piMultiAlt || valueOptions.length > 0
          const altColors = ['#00aac8', '#6464ff', '#ff64c8', '#ffb020', '#44cc88']
          const fmt = (n: number): string =>
            n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          return (
            <div
              style={{
                marginBottom: '16px',
                padding: '12px 14px',
                borderRadius: '8px',
                background: 'rgba(var(--accent-primary-rgb), 0.06)',
                border: '1px solid rgba(var(--accent-primary-rgb), 0.15)'
              }}
            >
              <div
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                  marginBottom: anyMultiAlt ? '8px' : '0'
                }}
              >
                Payable Premium ({discountLabel})
              </div>
              {valueOptions.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {valueOptions.map((opt, idx) => (
                    <div key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          minWidth: '140px'
                        }}
                      >
                        {opt.label || `Option ${idx + 1}`}
                      </span>
                      <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {currency} {fmt(computePayable(opt.premiumAmount || 0))}
                      </span>
                    </div>
                  ))}
                  {quotation.ivEnabled && quotation.ivPremiumAmount != null && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          minWidth: '140px'
                        }}
                      >
                        Increased Value
                      </span>
                      <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {currency} {fmt(ivPayable)}
                      </span>
                    </div>
                  )}
                </div>
              ) : piMultiAlt ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {piAlternatives.map((alt, idx) => (
                    <div key={alt.id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: altColors[idx % altColors.length],
                          minWidth: '140px'
                        }}
                      >
                        {alt.label || `Alt ${idx + 1}`}
                      </span>
                      <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {currency} {fmt(computePayable(alt.premiumAmount || 0))}
                      </span>
                    </div>
                  ))}
                </div>
              ) : hullMultiAlt ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {hullAlternatives.map((alt, idx) => {
                    const clause = hullClauses.find((c) => c.id === alt.hullClauseId)
                    const vessel = alt.vesselScopeId
                      ? qVessels.find((v) => v.id === alt.vesselScopeId)
                      : null
                    const altLabel = vessel
                      ? `${(vessel.name || vessel.vesselLabel).toUpperCase()}${clause ? ` (${clause.code})` : ''}`
                      : `Alt ${idx + 1}${clause ? ` (${clause.code})` : ''}`
                    return (
                      <div
                        key={alt.id}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                      >
                        <span
                          style={{
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            color: altColors[idx % altColors.length],
                            minWidth: '140px'
                          }}
                        >
                          {altLabel}
                        </span>
                        <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                          {currency} {fmt(computePayable(alt.premiumAmount || 0))}
                        </span>
                      </div>
                    )
                  })}
                  {quotation.ivEnabled && quotation.ivPremiumAmount != null && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          minWidth: '140px'
                        }}
                      >
                        Increased Value
                      </span>
                      <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                        {currency} {fmt(ivPayable)}
                      </span>
                    </div>
                  )}
                </div>
              ) : ivTechnical > 0 ? (
                (() => {
                  const total = computePayablePremium(
                    technicalPremium + ivTechnical,
                    quotation,
                    discounts
                  )
                  const lines = [
                    { label: 'Section A (H&M)', amount: round2(total - ivPayable) },
                    { label: 'Section B (IV)', amount: ivPayable },
                    { label: 'Total', amount: total }
                  ]
                  return (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        marginTop: '8px'
                      }}
                    >
                      {lines.map((l) => (
                        <div
                          key={l.label}
                          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                        >
                          <span
                            style={{
                              fontSize: '0.82rem',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              minWidth: '140px'
                            }}
                          >
                            {l.label}
                          </span>
                          <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                            {currency} {fmt(l.amount)}
                          </span>
                          {l.label === 'Total' && numInst > 1 && (
                            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              · {numInst} × {currency} {fmt(total / numInst)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                })()
              ) : (
                <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                  {currency} {fmt(payablePremium)}
                </span>
              )}
            </div>
          )
        })()}

      {/* Discounts: NCB and UPCC */}
      <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', marginBottom: '20px' }}>
        <div
          style={{
            padding: '14px 18px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)',
            flex: '1 1 260px'
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.85rem',
              cursor: 'pointer',
              marginBottom: '8px'
            }}
          >
            <input
              type="checkbox"
              checked={quotation.ncbEnabled}
              onChange={(e) => {
                const enabling = e.target.checked
                setQ((p) => ({ ...p, ncbEnabled: enabling }))
                updateField('ncbEnabled', enabling)
                if (enabling && !quotation.ncbText) {
                  const def = ncbTemplates.find((t) => t.isDefault)?.text
                  if (def) {
                    setQ((p) => ({ ...p, ncbText: def }))
                    updateField('ncbText', def)
                  }
                }
              }}
              style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
            />
            <span style={{ fontWeight: 600 }}>No Claims Bonus (NCB)</span>
          </label>
          {quotation.ncbEnabled && (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '24px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="radio"
                    name="ncbType"
                    checked={ncbType === 'percentage'}
                    onChange={() => {
                      setQ((p) => ({ ...p, ncbDiscountType: 'percentage' }))
                      updateField('ncbDiscountType', 'percentage')
                    }}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Percentage
                </label>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="radio"
                    name="ncbType"
                    checked={ncbType === 'amount'}
                    onChange={() => {
                      setQ((p) => ({ ...p, ncbDiscountType: 'amount' }))
                      updateField('ncbDiscountType', 'amount')
                    }}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Fixed Amount
                </label>
              </div>
              {ncbType === 'percentage' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.8rem' }}>Discount:</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={quotation.ncbDiscountPercent || ''}
                    onChange={(e) =>
                      setQ((p) => ({
                        ...p,
                        ncbDiscountPercent: parseFloat(e.target.value) || undefined
                      }))
                    }
                    onBlur={(e) =>
                      updateField('ncbDiscountPercent', parseFloat(e.target.value) || null)
                    }
                    style={{ width: '70px', padding: '3px 6px' }}
                  />
                  <span style={{ fontSize: '0.8rem' }}>%</span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.8rem' }}>Amount:</span>
                  <span style={{ fontSize: '0.8rem' }}>{currency}</span>
                  <MoneyInput
                    value={quotation.ncbDiscountAmount}
                    onChange={(val) => setQ((p) => ({ ...p, ncbDiscountAmount: val || undefined }))}
                    onBlur={(val) => updateField('ncbDiscountAmount', val || null)}
                    style={{ width: '120px', padding: '3px 6px' }}
                  />
                </div>
              )}
              <div style={{ marginBottom: '6px' }}>
                <select
                  value=""
                  onChange={(e) => {
                    const tpl = ncbTemplates.find((t) => t.id === e.target.value)
                    if (tpl) {
                      setQ((p) => ({ ...p, ncbText: tpl.text }))
                      updateField('ncbText', tpl.text)
                    }
                  }}
                  style={{ width: '100%' }}
                >
                  <option value="">
                    {ncbTemplates.length > 0
                      ? 'Load from template...'
                      : 'No templates — create in Quotation Settings → General → NCB / UPCC'}
                  </option>
                  {ncbTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <RichTextEditor
                value={quotation.ncbText || ''}
                onChange={(val) => {
                  setQ((p) => ({ ...p, ncbText: val }))
                  updateField('ncbText', val)
                }}
                placeholder="NCB terms text..."
                minHeight={120}
                showFontSize
                showFontFamily
                showAlignment
                showLineSpacing
              />
            </div>
          )}
        </div>
        <div
          style={{
            padding: '14px 18px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)',
            flex: '1 1 260px'
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.85rem',
              cursor: 'pointer',
              marginBottom: '8px'
            }}
          >
            <input
              type="checkbox"
              checked={quotation.upccEnabled}
              onChange={(e) => {
                const enabling = e.target.checked
                setQ((p) => ({ ...p, upccEnabled: enabling }))
                updateField('upccEnabled', enabling)
                if (enabling && !quotation.upccText) {
                  const def = upccTemplates.find((t) => t.isDefault)?.text
                  if (def) {
                    setQ((p) => ({ ...p, upccText: def }))
                    updateField('upccText', def)
                  }
                }
              }}
              style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
            />
            <span style={{ fontWeight: 600 }}>{quotation.upccTitle || DEFAULT_UPCC_TITLE}</span>
          </label>
          {quotation.upccEnabled && (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '24px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Section name
                </span>
                <input
                  value={quotation.upccTitle || ''}
                  placeholder={DEFAULT_UPCC_TITLE}
                  onChange={(e) => setQ((p) => ({ ...p, upccTitle: e.target.value }))}
                  onBlur={(e) => updateField('upccTitle', e.target.value.trim() || null)}
                  style={{ flex: 1, padding: '6px 8px', fontSize: '0.82rem' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="radio"
                    name="upccType"
                    checked={upccType === 'percentage'}
                    onChange={() => {
                      setQ((p) => ({ ...p, upccDiscountType: 'percentage' }))
                      updateField('upccDiscountType', 'percentage')
                    }}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Percentage
                </label>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="radio"
                    name="upccType"
                    checked={upccType === 'amount'}
                    onChange={() => {
                      setQ((p) => ({ ...p, upccDiscountType: 'amount' }))
                      updateField('upccDiscountType', 'amount')
                    }}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Fixed Amount
                </label>
              </div>
              {upccType === 'percentage' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.8rem' }}>Discount:</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={quotation.upccDiscountPercent || ''}
                    onChange={(e) =>
                      setQ((p) => ({
                        ...p,
                        upccDiscountPercent: parseFloat(e.target.value) || undefined
                      }))
                    }
                    onBlur={(e) =>
                      updateField('upccDiscountPercent', parseFloat(e.target.value) || null)
                    }
                    style={{ width: '70px', padding: '3px 6px' }}
                  />
                  <span style={{ fontSize: '0.8rem' }}>%</span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.8rem' }}>Amount:</span>
                  <span style={{ fontSize: '0.8rem' }}>{currency}</span>
                  <MoneyInput
                    value={quotation.upccDiscountAmount}
                    onChange={(val) =>
                      setQ((p) => ({ ...p, upccDiscountAmount: val || undefined }))
                    }
                    onBlur={(val) => updateField('upccDiscountAmount', val || null)}
                    style={{ width: '120px', padding: '3px 6px' }}
                  />
                </div>
              )}
              <div style={{ marginBottom: '6px' }}>
                <select
                  value=""
                  onChange={(e) => {
                    const tpl = upccTemplates.find((t) => t.id === e.target.value)
                    if (tpl) {
                      setQ((p) => ({ ...p, upccText: tpl.text }))
                      updateField('upccText', tpl.text)
                    }
                  }}
                  style={{ width: '100%' }}
                >
                  <option value="">
                    {upccTemplates.length > 0
                      ? 'Load from template...'
                      : 'No templates — create in Quotation Settings → General → NCB / UPCC'}
                  </option>
                  {upccTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <RichTextEditor
                value={quotation.upccText || ''}
                onChange={(val) => {
                  setQ((p) => ({ ...p, upccText: val }))
                  updateField('upccText', val)
                }}
                placeholder="UPCC terms text..."
                minHeight={120}
                showFontSize
                showFontFamily
                showAlignment
                showLineSpacing
              />
            </div>
          )}
        </div>
      </div>

      {/* Additional discounts (beyond NCB/UPCC) — applied to payable after NCB/UPCC */}
      <div
        style={{
          marginBottom: '20px',
          padding: '14px 18px',
          borderRadius: '8px',
          border: '1px solid var(--table-border)'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: discounts.length > 0 ? '12px' : '0'
          }}
        >
          <h4 style={{ fontSize: '0.9rem', margin: 0 }}>Additional Discounts</h4>
          <button
            className="btn-secondary"
            style={{
              fontSize: '0.78rem',
              padding: '5px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
            onClick={async () => {
              const created = await window.api.quotationDiscountAdd(quotation.id, {
                label: '',
                discountType: 'percentage',
                percent: null,
                amount: null,
                text: ''
              })
              if (created && !isIpcError(created)) setDiscounts((prev) => [...prev, created])
            }}
          >
            <Plus size={14} /> Add Discount
          </button>
        </div>
        {discounts.length === 0 ? (
          <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0 0' }}>
            No extra discounts. Use these for discounts other than NCB/UPCC — each is applied to the
            payable premium in order, unless it is marked as not deducted (a discount granted
            later). Wording supports <code>{'{amount}'}</code>, <code>{'{percentage}'}</code> and{' '}
            <code>{'{currency}'}</code>.
          </p>
        ) : (
          discounts.map((d, idx) => {
            const patch = (u: Partial<QuotationDiscount>): void =>
              setDiscounts((prev) => prev.map((x) => (x.id === d.id ? { ...x, ...u } : x)))
            const save = (u: Partial<QuotationDiscount>): Promise<void> =>
              window.api.quotationDiscountUpdate(d.id, u)
            return (
              <div
                key={d.id}
                {...discountSort.rowProps(idx)}
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--table-border)',
                  marginBottom: '8px'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <DragHandle
                    {...discountSort.handleProps(idx, `Move discount ${d.label || idx + 1}`)}
                  />
                  <input
                    value={d.label || ''}
                    placeholder="Discount name (e.g. Loyalty Discount)"
                    onChange={(e) => patch({ label: e.target.value })}
                    onBlur={(e) => save({ label: e.target.value })}
                    style={{ flex: '1 1 200px' }}
                  />
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '0.78rem',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="radio"
                      name={`dtype-${d.id}`}
                      checked={d.discountType === 'percentage'}
                      onChange={() => {
                        patch({ discountType: 'percentage' })
                        save({ discountType: 'percentage' })
                      }}
                      style={{ accentColor: 'var(--accent-primary)' }}
                    />{' '}
                    %
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '0.78rem',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="radio"
                      name={`dtype-${d.id}`}
                      checked={d.discountType === 'amount'}
                      onChange={() => {
                        patch({ discountType: 'amount' })
                        save({ discountType: 'amount' })
                      }}
                      style={{ accentColor: 'var(--accent-primary)' }}
                    />{' '}
                    Amount
                  </label>
                  {d.discountType === 'amount' ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ fontSize: '0.78rem' }}>{currency}</span>
                      <MoneyInput
                        value={d.amount}
                        onChange={(val) => patch({ amount: val ?? null })}
                        onBlur={(val) => save({ amount: val ?? null })}
                        style={{ width: '110px' }}
                        showZero
                      />
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        value={d.percent ?? ''}
                        onChange={(e) =>
                          patch({ percent: e.target.value ? parseFloat(e.target.value) : null })
                        }
                        onBlur={(e) =>
                          save({ percent: e.target.value ? parseFloat(e.target.value) : null })
                        }
                        style={{ width: '70px' }}
                      />
                      <span style={{ fontSize: '0.78rem' }}>%</span>
                    </div>
                  )}
                  <button
                    title="Delete"
                    aria-label="Delete"
                    onClick={async () => {
                      await window.api.quotationDiscountDelete(d.id)
                      setDiscounts((prev) => prev.filter((x) => x.id !== d.id))
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--danger)',
                      padding: '2px'
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.76rem',
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Placement:
                  </span>
                  <select
                    value={d.targetSection || ''}
                    onChange={(e) => {
                      const v = e.target.value || null
                      patch({ targetSection: v })
                      save({ targetSection: v })
                    }}
                    style={{ flex: '0 1 260px' }}
                  >
                    <option value="">Own section</option>
                    {getDefaultSectionOrder(quotation.quotationTypeCode)
                      .filter((k) => DISCOUNT_PLACEMENTS.includes(k) || k === d.targetSection)
                      .map((k) => (
                        <option key={k} value={k}>
                          {SECTION_LABELS[k] || k}
                        </option>
                      ))}
                  </select>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                    {d.targetSection === 'premium'
                      ? 'Wording placed right below the premium, before the payment texts'
                      : d.targetSection
                        ? 'Wording appended to this section'
                        : 'Renders as its own section'}
                  </span>
                </div>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginBottom: '8px',
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    width: 'fit-content'
                  }}
                  title="For a discount given later (e.g. if the assured does something): the wording is printed, the premium is not reduced"
                >
                  <input
                    type="checkbox"
                    checked={!!d.excludeFromPremium}
                    onChange={(e) => {
                      patch({ excludeFromPremium: e.target.checked })
                      save({ excludeFromPremium: e.target.checked })
                    }}
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                  Not deducted from the premium (discount granted later)
                </label>
                {d.excludeFromPremium && (
                  <div
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--text-secondary)',
                      margin: '-4px 0 8px 22px'
                    }}
                  >
                    Only the wording is printed. The payable premium and instalments stay as they
                    are.
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flexWrap: 'wrap',
                    marginBottom: '6px',
                    fontSize: '0.72rem',
                    color: 'var(--text-secondary)'
                  }}
                >
                  <span>Placeholders:</span>
                  {DISCOUNT_FIELDS.map((f) => (
                    <code
                      key={f.key}
                      title={f.label}
                      style={{
                        padding: '1px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--table-border)',
                        color: 'var(--text-primary)'
                      }}
                    >
                      {f.key}
                    </code>
                  ))}
                  <span>(use Insert Field in the toolbar)</span>
                </div>
                <RichTextEditor
                  value={d.text || ''}
                  onChange={(val) => {
                    patch({ text: val })
                    save({ text: val })
                  }}
                  placeholder="Wording — use {amount}, {percentage} and {currency} placeholders…"
                  minHeight={80}
                  showFontSize
                  showAlignment
                  showPlaceholders
                  placeholderItems={DISCOUNT_FIELDS}
                />
              </div>
            )
          })
        )}
      </div>

      {/* Instalment Schedule moved up — right after count input */}

      {/* Non-refundable option — below instalment schedule */}
      <div
        style={{
          marginBottom: '20px',
          padding: '14px 18px',
          borderRadius: '8px',
          border: '1px solid var(--table-border)'
        }}
      >
        <h4 style={{ fontSize: '0.9rem', marginBottom: '10px' }}>Non-Refundable</h4>
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.82rem',
              cursor: 'pointer'
            }}
          >
            <input
              type="radio"
              name="nonRefundable"
              checked={!quotation.nonRefundableType}
              onChange={() => {
                setQ((p) => ({ ...p, nonRefundableType: null, nonRefundablePercent: undefined }))
                updateField('nonRefundableType', null)
                updateField('nonRefundablePercent', null)
              }}
              style={{ accentColor: 'var(--accent-primary)' }}
            />
            None
          </label>
          {(quotation.numInstalments || 1) > 1 && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.82rem',
                cursor: 'pointer'
              }}
            >
              <input
                type="radio"
                name="nonRefundable"
                checked={quotation.nonRefundableType === 'first_instalment'}
                onChange={() => {
                  const defaultText =
                    quotation.sectionTextsOverride?.nonRefundableFirstText ??
                    getEffectiveText('nonRefundableFirstText')
                  setQ((p) => ({
                    ...p,
                    nonRefundableType: 'first_instalment',
                    nonRefundablePercent: undefined,
                    sectionTextsOverride: {
                      ...(p.sectionTextsOverride || {}),
                      nonRefundableFirstText:
                        p.sectionTextsOverride?.nonRefundableFirstText || defaultText
                    }
                  }))
                  updateField('nonRefundableType', 'first_instalment')
                  updateField('nonRefundablePercent', null)
                  if (!quotation.sectionTextsOverride?.nonRefundableFirstText) {
                    const override = {
                      ...(quotation.sectionTextsOverride || {}),
                      nonRefundableFirstText: defaultText
                    }
                    updateField('sectionTextsOverride', override)
                  }
                }}
                style={{ accentColor: 'var(--accent-primary)' }}
              />
              1st instalment is non-refundable
            </label>
          )}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.82rem',
              cursor: 'pointer'
            }}
          >
            <input
              type="radio"
              name="nonRefundable"
              checked={quotation.nonRefundableType === 'percentage'}
              onChange={() => {
                const defaultText =
                  quotation.sectionTextsOverride?.nonRefundablePercentText ??
                  getEffectiveText('nonRefundablePercentText')
                setQ((p) => ({
                  ...p,
                  nonRefundableType: 'percentage',
                  nonRefundablePercent: quotation.nonRefundablePercent || 25,
                  sectionTextsOverride: {
                    ...(p.sectionTextsOverride || {}),
                    nonRefundablePercentText:
                      p.sectionTextsOverride?.nonRefundablePercentText || defaultText
                  }
                }))
                updateField('nonRefundableType', 'percentage')
                if (!quotation.nonRefundablePercent) updateField('nonRefundablePercent', 25)
                if (!quotation.sectionTextsOverride?.nonRefundablePercentText) {
                  const override = {
                    ...(quotation.sectionTextsOverride || {}),
                    nonRefundablePercentText: defaultText
                  }
                  updateField('sectionTextsOverride', override)
                }
              }}
              style={{ accentColor: 'var(--accent-primary)' }}
            />
            Percentage of premium
          </label>
          {quotation.nonRefundableType === 'percentage' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={quotation.nonRefundablePercent || ''}
                onChange={(e) =>
                  setQ((p) => ({
                    ...p,
                    nonRefundablePercent: parseFloat(e.target.value) || undefined
                  }))
                }
                onBlur={(e) =>
                  updateField('nonRefundablePercent', parseFloat(e.target.value) || null)
                }
                style={{ width: '70px', padding: '3px 6px' }}
              />
              <span style={{ fontSize: '0.8rem' }}>%</span>
            </div>
          )}
        </div>
        {quotation.nonRefundableType && (
          <div className="form-grid" style={{ gridTemplateColumns: '1fr', marginTop: '10px' }}>
            <Field
              label="Non-refundable sentence (appears in export after 1st instalment)"
              hint={
                quotation.nonRefundableType === 'percentage'
                  ? 'Use {percent} as placeholder for the percentage value'
                  : undefined
              }
            >
              <textarea
                value={
                  quotation.nonRefundableType === 'first_instalment'
                    ? stripHtml(
                        quotation.sectionTextsOverride?.nonRefundableFirstText ??
                          getEffectiveText('nonRefundableFirstText')
                      )
                    : stripHtml(
                        quotation.sectionTextsOverride?.nonRefundablePercentText ??
                          getEffectiveText('nonRefundablePercentText')
                      ).replace(/\{percent\}/g, String(quotation.nonRefundablePercent || '___'))
                }
                onChange={(e) => {
                  const key =
                    quotation.nonRefundableType === 'first_instalment'
                      ? 'nonRefundableFirstText'
                      : 'nonRefundablePercentText'
                  const val = e.target.value
                  setQ((p) => ({
                    ...p,
                    sectionTextsOverride: { ...(p.sectionTextsOverride || {}), [key]: val }
                  }))
                }}
                onBlur={() => {
                  setQ((p) => {
                    updateField('sectionTextsOverride', p.sectionTextsOverride)
                    return p
                  })
                }}
                style={{ maxWidth: '600px', minHeight: '40px', resize: 'vertical' }}
              />
            </Field>
          </div>
        )}
      </div>

      {/* Outstanding premium notice */}
      <div
        style={{
          marginBottom: '20px',
          padding: '12px 14px',
          borderRadius: '8px',
          border: '1px solid var(--table-border)'
        }}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            fontSize: '0.85rem',
            marginBottom: quotation.outstandingPremiumEnabled ? '10px' : '0'
          }}
        >
          <input
            type="checkbox"
            checked={quotation.outstandingPremiumEnabled || false}
            onChange={async (e) => {
              const enabled = e.target.checked
              setQ((p) => ({ ...p, outstandingPremiumEnabled: enabled }))
              updateField('outstandingPremiumEnabled', enabled)
              if (enabled && !quotation.outstandingPremiumText) {
                try {
                  // Check quotation standard texts first, then policy settings, then hardcoded default
                  const [globalTexts, policyRaw] = await Promise.all([
                    masterData('piGetSectionTexts'),
                    cachedSetting('policyExportSettings')
                  ])
                  const qDefault = globalTexts?.outstandingPremiumDefaultText
                  const pDefault = policyRaw
                    ? JSON.parse(policyRaw).outstandingPremiumDefaultText
                    : null
                  const text = htmlToPlainText(
                    qDefault || pDefault || 'All outstanding premium to be settled prior inception'
                  )
                  setQ((p) => ({ ...p, outstandingPremiumText: text }))
                  updateField('outstandingPremiumText', text)
                } catch {
                  /* settings unavailable: leave the text empty for the user to fill */
                }
              }
            }}
            style={{ width: '18px', height: '18px', accentColor: 'var(--accent-primary)' }}
          />
          Outstanding premium notice
        </label>
        {quotation.outstandingPremiumEnabled && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <input
              type="text"
              value={htmlToPlainText(quotation.outstandingPremiumText || '')}
              onChange={(e) => setQ((p) => ({ ...p, outstandingPremiumText: e.target.value }))}
              onBlur={(e) => updateField('outstandingPremiumText', e.target.value)}
              placeholder="All outstanding premium to be settled prior inception"
              style={{ width: '100%', maxWidth: '600px' }}
            />
            <div style={{ display: 'flex', gap: '16px' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  color: 'var(--text-secondary)'
                }}
              >
                <input
                  type="checkbox"
                  checked={quotation.outstandingPremiumBold !== false}
                  onChange={(e) => {
                    setQ((p) => ({ ...p, outstandingPremiumBold: e.target.checked }))
                    updateField('outstandingPremiumBold', e.target.checked)
                  }}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                />
                Bold
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  color: 'var(--text-secondary)'
                }}
              >
                <input
                  type="checkbox"
                  checked={quotation.outstandingPremiumUnderline !== false}
                  onChange={(e) => {
                    setQ((p) => ({ ...p, outstandingPremiumUnderline: e.target.checked }))
                    updateField('outstandingPremiumUnderline', e.target.checked)
                  }}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                />
                Underline
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Full premium in case of loss */}
      {!isCargo && (
        <div
          style={{
            marginBottom: '20px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)'
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
              fontSize: '0.85rem',
              marginBottom: quotation.fullPremiumLossEnabled ? '10px' : '0'
            }}
          >
            <input
              type="checkbox"
              checked={quotation.fullPremiumLossEnabled || false}
              onChange={async (e) => {
                const enabled = e.target.checked
                setQ((p) => ({ ...p, fullPremiumLossEnabled: enabled }))
                updateField('fullPremiumLossEnabled', enabled)
                if (enabled && !quotation.fullPremiumLossText) {
                  try {
                    const [globalTexts, policyRaw] = await Promise.all([
                      masterData('piGetSectionTexts'),
                      cachedSetting('policyExportSettings')
                    ])
                    const qDefault = globalTexts?.fullPremiumLossDefaultText
                    const pDefault = policyRaw
                      ? JSON.parse(policyRaw).fullPremiumLossDefaultText
                      : null
                    const text = htmlToPlainText(
                      qDefault || pDefault || 'Full annual premium payable in case of loss.'
                    )
                    setQ((p) => ({ ...p, fullPremiumLossText: text }))
                    updateField('fullPremiumLossText', text)
                  } catch {
                    /* settings unavailable: leave the text empty for the user to fill */
                  }
                }
              }}
              style={{ width: '18px', height: '18px', accentColor: 'var(--accent-primary)' }}
            />
            Full premium in case of loss
          </label>
          {quotation.fullPremiumLossEnabled && (
            <input
              type="text"
              value={htmlToPlainText(quotation.fullPremiumLossText || '')}
              onChange={(e) => setQ((p) => ({ ...p, fullPremiumLossText: e.target.value }))}
              onBlur={(e) => updateField('fullPremiumLossText', e.target.value)}
              placeholder="Full annual premium payable in case of loss."
              style={{ width: '100%', maxWidth: '600px' }}
            />
          )}
        </div>
      )}

      {/* Additional premium instructions */}
      <div className="form-grid" style={{ gridTemplateColumns: '1fr', marginBottom: '20px' }}>
        <Field label="Additional premium instructions">
          <RichTextEditor
            value={quotation.premiumAdditionalText || ''}
            onChange={(val) => {
              setQ((p) => ({ ...p, premiumAdditionalText: val }))
              updateField('premiumAdditionalText', val)
            }}
            minHeight={60}
            maxWidth="600px"
            showFontSize
            showAlignment
            showLineSpacing
          />
        </Field>
      </div>
    </div>
  )
}
