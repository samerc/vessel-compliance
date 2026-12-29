import { useState, useEffect } from 'react'
import { Plus, Trash2, Pencil } from 'lucide-react'
import {
  Quotation,
  QuotationSubLimit,
  QuotationVessel,
  QuotationPIAlternative,
  PISectionTexts
} from '../../../../shared/types'
import RichTextEditor from '../RichTextEditor'
import { MoneyInput, StrMoneyInput } from './shared'
import { ALT_COLORS } from './sharedUtils'
import { sanitizeHtml } from '../../utils/sanitize'
import { asArray, ok } from '../../utils/ipc'
import { isPiLike } from '../../../../shared/quotationTypes'
import { masterData } from './masterDataCache'

export default function LiabilityTab({
  quotation,
  updateField,
  setQ,
  showSuccess,
  getEffectiveText
}: {
  quotation: Quotation
  updateField: (f: string, v: unknown) => void
  setQ: (fn: (p: Quotation) => Quotation) => void
  showSuccess: (m: string) => void
  showError: (m: string) => void
  getEffectiveText: (key: keyof PISectionTexts) => string
}): React.JSX.Element {
  const [subLimits, setSubLimits] = useState<QuotationSubLimit[]>([])
  const [templates, setTemplates] = useState<
    import('../../../../shared/types').PISubLimitTemplate[]
  >([])
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [piAlts, setPiAlts] = useState<QuotationPIAlternative[]>([])
  // Alternatives without a limit of their own print the quotation's: shown, saved only on a change
  const [followMain, setFollowMain] = useState<string[]>([])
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
  const [newText, setNewText] = useState('')
  const [newAmount, setNewAmount] = useState('')
  // A new sub-limit is in the limit's currency (the quotation's unless changed there)
  const lolCurrency = quotation.limitOfLiabilityCurrency || quotation.premiumCurrency || 'USD'
  const [newCurrency, setNewCurrency] = useState(lolCurrency)
  const [showStandardText, setShowStandardText] = useState(false)

  const [reloadKey, setReloadKey] = useState(0)
  const quotationId = quotation.id
  const typeCode = quotation.quotationTypeCode

  const mainLimit = quotation.limitOfLiabilityAmount || null
  const saveAltLimit = async (altId: string, amount: number | null): Promise<void> => {
    if (followMain.includes(altId) && amount === mainLimit) return
    ok(await window.api.piUpdateQuotationAlternative(altId, { lolAmount: amount }))
    // The others had the quotation's limit: now that one differs, each has its own
    for (const id of followMain)
      if (id !== altId)
        ok(await window.api.piUpdateQuotationAlternative(id, { lolAmount: mainLimit }))
    setFollowMain([])
  }

  // Loads on mount and again whenever loadData() bumps reloadKey.
  useEffect(() => {
    let alive = true
    const run = async (): Promise<void> => {
      const [sl, tmpl, qv] = await Promise.all([
        window.api.getQuotationSubLimits(quotationId),
        masterData('piGetSubLimitTemplates'),
        window.api.getQuotationVessels(quotationId)
      ])
      if (!alive) return
      setSubLimits(asArray(sl))
      setTemplates(Array.isArray(tmpl) ? tmpl : [])
      setQVessels(Array.isArray(qv) ? qv : [])
      if (isPiLike(typeCode)) {
        const [alts, lolOpts] = await Promise.all([
          window.api.piGetQuotationAlternatives(quotationId),
          window.api.lolGetOptions(quotationId)
        ])
        if (!alive) return
        const list = asArray<QuotationPIAlternative>(alts)
        const own = list.some((a) => a.lolAmount != null)
        setFollowMain(own || !mainLimit ? [] : list.map((a) => a.id))
        setPiAlts(own || !mainLimit ? list : list.map((a) => ({ ...a, lolAmount: mainLimit })))
        setLolOptions(Array.isArray(lolOpts) ? lolOpts : [])
      }
    }
    void run()
    return () => {
      alive = false
    }
  }, [quotationId, typeCode, reloadKey, mainLimit])
  const loadData = (): void => setReloadKey((k) => k + 1)

  const handleAddSubLimit = async (): Promise<void> => {
    if (!newText.trim()) return
    await window.api.addQuotationSubLimit({
      quotationId: quotation.id,
      text: newText,
      amount: parseFloat(newAmount) || 0,
      currency: newCurrency
    })
    setNewText('')
    setNewAmount('')
    setNewCurrency(lolCurrency)
    showSuccess('Sub-limit added')
    loadData()
  }

  const applyTemplate = (templateId: string): void => {
    const t = templates.find((x) => x.id === templateId)
    if (!t) return
    setNewText(t.textTemplate)
    setNewCurrency(lolCurrency)
    setNewAmount('')
  }

  // Resolve the {amount}/{currency} shown in the preview. When the limit lives on alternatives
  // (P&I alternatives or LOL options) rather than the quotation, derive it from them — mirroring the
  // export: all alternatives with the SAME limit collapse to one amount; differing limits show
  // "values as per below".
  const altLolItems =
    piAlts.length >= 2
      ? piAlts
          .filter((a) => a.lolAmount != null)
          .map((a) => ({
            amount: a.lolAmount as number,
            currency: a.lolCurrency || quotation.limitOfLiabilityCurrency || 'USD'
          }))
      : lolOptions
          .filter((o) => o.amount != null)
          .map((o) => ({
            amount: o.amount,
            currency: o.currency || quotation.limitOfLiabilityCurrency || 'USD'
          }))
  let previewCurrency = quotation.limitOfLiabilityCurrency || 'USD'
  let previewAmount: string
  if (altLolItems.length > 0) {
    const allSame = altLolItems.every(
      (x) => x.amount === altLolItems[0].amount && x.currency === altLolItems[0].currency
    )
    if (allSame) {
      previewCurrency = altLolItems[0].currency
      previewAmount = altLolItems[0].amount.toLocaleString()
    } else {
      previewAmount = 'values as per below'
    }
  } else if (quotation.limitOfLiabilityAmount) {
    previewAmount = quotation.limitOfLiabilityAmount.toLocaleString()
  } else {
    // No main amount: the vessels' own amounts (the same for all, or listed per vessel)
    const own = qVessels.map((v) => quotation.limitOfLiabilityVesselAmounts?.[v.id])
    previewAmount =
      qVessels.length >= 2 && own.every((a) => a)
        ? own.every((a) => a === own[0])
          ? `${own[0]!.toLocaleString()} (each vessel)`
          : 'values as per above'
        : '___'
  }
  // Standard text with placeholders replaced
  const resolvedStandardText = (
    quotation.sectionTextsOverride?.limitOfLiabilityDefaultText ??
    getEffectiveText('limitOfLiabilityDefaultText')
  )
    .replace(/\{currency\}/g, previewCurrency)
    .replace(/\{amount\}/g, previewAmount)

  return (
    <div>
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Limit of Liability</h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        Set the limit of liability and configure sub-limits if required.
      </p>
      {piAlts.length >= 2 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            marginBottom: '16px',
            maxWidth: '600px'
          }}
        >
          {piAlts.map((alt, idx) => (
            <div
              key={alt.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 14px',
                borderRadius: '8px',
                border: '1px solid var(--table-border)',
                borderLeft: `3px solid ${ALT_COLORS[idx % ALT_COLORS.length]}`
              }}
            >
              <label
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: ALT_COLORS[idx % ALT_COLORS.length],
                  minWidth: '140px'
                }}
              >
                {alt.label || `Alternative ${idx + 1}`}
              </label>
              <input
                type="text"
                value={alt.lolCurrency || quotation.limitOfLiabilityCurrency || 'USD'}
                onChange={(e) => {
                  const val = e.target.value
                  setPiAlts((prev) =>
                    prev.map((a) => (a.id === alt.id ? { ...a, lolCurrency: val } : a))
                  )
                }}
                onBlur={(e) =>
                  window.api
                    .piUpdateQuotationAlternative(alt.id, {
                      lolCurrency: e.target.value || undefined
                    })
                    .then(ok)
                }
                style={{ width: '60px', fontSize: '0.85rem', textAlign: 'center' }}
              />
              <MoneyInput
                value={alt.lolAmount}
                onChange={(val) =>
                  setPiAlts((prev) =>
                    prev.map((a) => (a.id === alt.id ? { ...a, lolAmount: val } : a))
                  )
                }
                onBlur={(val) => saveAltLimit(alt.id, val ?? null)}
                placeholder="LOL Amount"
                style={{ flex: 1, maxWidth: '200px', fontSize: '0.85rem', textAlign: 'right' }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            gap: '12px',
            marginBottom: '16px',
            flexWrap: 'wrap',
            maxWidth: '600px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Currency:</span>
            <input
              type="text"
              value={quotation.limitOfLiabilityCurrency || 'USD'}
              onChange={(e) => {
                setQ((p) => ({ ...p, limitOfLiabilityCurrency: e.target.value }))
              }}
              onBlur={(e) => updateField('limitOfLiabilityCurrency', e.target.value)}
              style={{ width: '70px' }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Amount:</span>
            <MoneyInput
              value={quotation.limitOfLiabilityAmount}
              onChange={(val) => setQ((p) => ({ ...p, limitOfLiabilityAmount: val }))}
              onBlur={(val) => updateField('limitOfLiabilityAmount', val ?? null)}
              style={{ width: '180px' }}
            />
          </div>
        </div>
      )}

      {/* LOL Alternatives. The cover of a policy has one limit */}
      {isPiLike(quotation.quotationTypeCode) && piAlts.length < 2 && !quotation.policyCover && (
        <div style={{ marginBottom: '20px' }}>
          {lolOptions.length > 0 ? (
            <>
              {lolOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    marginBottom: '8px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--table-border)',
                    borderLeft: `3px solid ${ALT_COLORS[idx % ALT_COLORS.length]}`
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: ALT_COLORS[idx % ALT_COLORS.length],
                      minWidth: '100px'
                    }}
                  >
                    {opt.label || `Alternative ${idx + 1}`}
                  </span>
                  <input
                    type="text"
                    value={opt.currency}
                    onChange={(e) =>
                      setLolOptions((prev) =>
                        prev.map((o) => (o.id === opt.id ? { ...o, currency: e.target.value } : o))
                      )
                    }
                    onBlur={(e) => window.api.lolUpdateOption(opt.id, { currency: e.target.value })}
                    style={{ width: '55px', fontSize: '0.85rem', textAlign: 'center' }}
                  />
                  <MoneyInput
                    value={opt.amount}
                    onChange={(val) =>
                      setLolOptions((prev) =>
                        prev.map((o) => (o.id === opt.id ? { ...o, amount: val || 0 } : o))
                      )
                    }
                    onBlur={(val) => window.api.lolUpdateOption(opt.id, { amount: val || 0 })}
                    placeholder="Amount"
                    style={{ flex: 1, maxWidth: '200px', fontSize: '0.85rem', textAlign: 'right' }}
                  />
                  <button
                    title="Delete"
                    aria-label="Delete"
                    onClick={async () => {
                      await window.api.lolDeleteOption(opt.id)
                      // If only one remains after delete, remove it too and restore to primary LOL
                      const remaining = lolOptions.filter((o) => o.id !== opt.id)
                      if (remaining.length === 1) {
                        updateField('limitOfLiabilityAmount', remaining[0].amount)
                        updateField('limitOfLiabilityCurrency', remaining[0].currency)
                        setQ((q) => ({
                          ...q,
                          limitOfLiabilityAmount: remaining[0].amount,
                          limitOfLiabilityCurrency: remaining[0].currency
                        }))
                        await window.api.lolDeleteOption(remaining[0].id)
                      }
                      loadData()
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--danger)',
                      padding: '4px'
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button
                onClick={async () => {
                  await window.api.lolAddOption(
                    quotation.id,
                    0,
                    quotation.limitOfLiabilityCurrency || 'USD'
                  )
                  loadData()
                }}
                className="btn-secondary"
                style={{
                  padding: '6px 12px',
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  marginTop: '4px'
                }}
              >
                <Plus size={13} /> Add Alternative
              </button>
            </>
          ) : (
            <button
              onClick={async () => {
                // Convert primary LOL to Alternative 1, create empty Alternative 2
                const currency = quotation.limitOfLiabilityCurrency || 'USD'
                const amount = quotation.limitOfLiabilityAmount || 0
                await window.api.lolAddOption(quotation.id, amount, currency, 'Alternative 1')
                await window.api.lolAddOption(quotation.id, 0, currency, 'Alternative 2')
                loadData()
              }}
              className="btn-secondary"
              style={{
                padding: '6px 12px',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <Plus size={14} /> Add LOL Alternative
            </button>
          )}
        </div>
      )}

      {/* Premiums are entered in the Premium tab; with 2+ limits they can also print here */}
      {isPiLike(quotation.quotationTypeCode) &&
        (lolOptions.length >= 2 ||
          (piAlts.length >= 2 &&
            new Set(piAlts.filter((a) => a.lolAmount != null).map((a) => a.lolAmount)).size >
              1)) && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.82rem',
              marginBottom: '16px',
              cursor: 'pointer'
            }}
            title="The premiums are always in the Premium section; this also lists them beside the limits"
          >
            <input
              type="checkbox"
              checked={!!quotation.lolShowPremium}
              onChange={(e) => {
                const v = e.target.checked
                setQ((p) => ({ ...p, lolShowPremium: v }))
                updateField('lolShowPremium', v)
              }}
            />
            Also show each alternative&apos;s premium next to its limit
          </label>
        )}

      {qVessels.length >= 2 && (
        <div style={{ marginBottom: '16px' }}>
          <label
            style={{
              fontSize: '0.78rem',
              color: 'var(--text-secondary)',
              display: 'block',
              marginBottom: '8px'
            }}
          >
            Per-Vessel Override (leave blank to use the amount above)
          </label>
          {qVessels.map((v) => {
            const va = quotation.limitOfLiabilityVesselAmounts || {}
            const vesselAmount = va[v.id]
            return (
              <div
                key={v.id}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}
              >
                <span
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    minWidth: '24px',
                    color: 'var(--accent-primary)'
                  }}
                >
                  {v.vesselLabel}
                </span>
                <span
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minWidth: '80px'
                  }}
                >
                  {(v.name || v.vesselLabel).toUpperCase()}
                </span>
                <MoneyInput
                  value={vesselAmount}
                  placeholder={quotation.limitOfLiabilityAmount?.toLocaleString() || '0'}
                  onChange={(val) => {
                    const updated = { ...(quotation.limitOfLiabilityVesselAmounts || {}) }
                    if (val !== undefined) updated[v.id] = val
                    else delete updated[v.id]
                    const newVal = Object.keys(updated).length > 0 ? updated : null
                    setQ((p) => ({ ...p, limitOfLiabilityVesselAmounts: newVal }))
                    updateField('limitOfLiabilityVesselAmounts', newVal)
                  }}
                  style={{ width: '160px', fontSize: '0.85rem', textAlign: 'right' }}
                />
              </div>
            )
          })}
        </div>
      )}

      {/* Standard text preview + override */}
      <div style={{ marginBottom: '14px' }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '6px' }}>
          Standard Text Preview:
        </div>
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '6px',
            background: 'var(--table-header-bg)',
            fontSize: '0.85rem',
            lineHeight: 1.6,
            marginBottom: '8px'
          }}
          dangerouslySetInnerHTML={{
            __html: sanitizeHtml(
              resolvedStandardText ||
                '<em style="color:var(--text-secondary)">No standard text configured</em>'
            )
          }}
        />
        <button
          type="button"
          onClick={() => setShowStandardText(!showStandardText)}
          className="btn-secondary"
          style={{
            fontSize: '0.78rem',
            padding: '4px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <Pencil size={12} /> {showStandardText ? 'Hide Editor' : 'Override Standard Text'}
          {quotation.sectionTextsOverride?.limitOfLiabilityDefaultText && (
            <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', marginLeft: '4px' }}>
              (customized)
            </span>
          )}
        </button>
        {showStandardText && (
          <div style={{ marginTop: '10px' }}>
            <div
              style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '6px' }}
            >
              Use <code>{'{amount}'}</code> and <code>{'{currency}'}</code> placeholders. Changes
              apply to this quotation only.
            </div>
            <RichTextEditor
              value={String(
                quotation.sectionTextsOverride?.limitOfLiabilityDefaultText ??
                  getEffectiveText('limitOfLiabilityDefaultText')
              )}
              onChange={(val) => {
                setQ((p) => {
                  const override = {
                    ...(p.sectionTextsOverride || {}),
                    limitOfLiabilityDefaultText: val
                  }
                  updateField('sectionTextsOverride', override)
                  return { ...p, sectionTextsOverride: override }
                })
              }}
              minHeight={60}
              showFontSize
              showAlignment
              showLineSpacing
            />
            {quotation.sectionTextsOverride?.limitOfLiabilityDefaultText && (
              <button
                type="button"
                onClick={() => {
                  setQ((p) => {
                    const override = { ...(p.sectionTextsOverride || {}) }
                    delete override.limitOfLiabilityDefaultText
                    updateField('sectionTextsOverride', override)
                    return { ...p, sectionTextsOverride: override }
                  })
                  showSuccess('Reset to global default')
                }}
                className="btn-secondary"
                style={{
                  marginTop: '6px',
                  fontSize: '0.75rem',
                  padding: '3px 10px',
                  color: 'var(--danger)'
                }}
              >
                Reset to Default
              </button>
            )}
          </div>
        )}
      </div>

      <h4 style={{ fontSize: '0.9rem', marginBottom: '10px' }}>Sub-Limits</h4>

      {templates.length > 0 && (
        <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', flexShrink: 0 }}>
            From template:
          </span>
          <select
            onChange={(e) => {
              if (e.target.value) {
                applyTemplate(e.target.value)
                e.target.value = ''
              }
            }}
            style={{ flex: 1, minWidth: 0, maxWidth: '420px', fontSize: '0.83rem' }}
          >
            <option value="">Pick a template…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {(t.textTemplate || '')
                  .replace(/\{currency\}/g, t.defaultCurrency || '')
                  .replace(/\{amount\}/g, '...')}
              </option>
            ))}
          </select>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          gap: '10px',
          marginBottom: '12px',
          flexWrap: 'wrap',
          alignItems: 'center'
        }}
      >
        <input
          type="text"
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Sub-limit description..."
          style={{ flex: 1, minWidth: '200px' }}
        />
        <input
          type="text"
          value={newCurrency}
          onChange={(e) => setNewCurrency(e.target.value)}
          style={{ width: '70px' }}
          placeholder="USD"
        />
        <StrMoneyInput
          value={newAmount}
          onChange={(s) => setNewAmount(s)}
          placeholder="Amount"
          style={{ width: '140px' }}
        />
        <button
          onClick={handleAddSubLimit}
          className="btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Plus size={16} /> Add
        </button>
      </div>
      {subLimits.map((sl) => (
        <div
          key={sl.id}
          style={{
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid var(--table-border)',
            marginBottom: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <span style={{ flex: 1, fontSize: '0.85rem' }}>
            {sl.currency} {sl.amount.toLocaleString()} — {sl.text}
          </span>
          <button
            title="Delete"
            aria-label="Delete"
            onClick={async () => {
              await window.api.deleteQuotationSubLimit(sl.id)
              loadData()
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--danger)',
              padding: '2px'
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
