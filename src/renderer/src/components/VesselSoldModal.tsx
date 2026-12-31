import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type {
  AssuredRole,
  Entity,
  SaleCancellation,
  SalePolicy,
  VesselAssured
} from '../../../shared/types'
import { Combobox, Field, Modal, DateInput } from './ui'
import { OfacService } from '../services/OfacService'
import { asArray } from '../utils/ipc'
import { formatDate } from '../utils/dateUtils'
import { todayIso } from '../utils/policyAssureds'
import { givenFromQuotation } from '../utils/givenFromQuotation'
import {
  atTime,
  cancellationWhen,
  parseGivenText,
  reclaimSentence,
  type CancellationResult
} from '../utils/cancellationCalc'
import {
  asField,
  creditFor,
  dueInstalments,
  money,
  needsCommission,
  premiumIsBefore,
  returnFor,
  returnNote,
  type PolicyChoice,
  type SaleAction
} from '../utils/cancellationChoice'
import { SOLD_REASON } from '../../../shared/cancellation'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import type { EndorsementStart } from './IssueEndorsement'
import ReturnPremium from './ReturnPremium'

interface NewOwnerRow {
  key: string
  role: string
  text: string
  entityId: string | null
}

const newRow = (role: string): NewOwnerRow => ({
  key: crypto.randomUUID(),
  role,
  text: '',
  entityId: null
})

const keyOf = (p: SalePolicy): string => p.vesselPolicyId || p.policyDocId || ''
const ALL = '*'
const clientName = (p: SalePolicy): string => p.brokerName || ''
const cancelAction = (p: SalePolicy): SaleAction => (p.policyDocId ? 'advice' : 'quiet')
/** A policy that had already ended (still marked active) is left as it is by default */
const hadEnded = (p: SalePolicy): boolean =>
  !!p.expiryDate && atTime(p.expiryDate, p.expiryTime) <= atTime(todayIso(), '12:00')

/**
 * A sale in one step: date and time, new name, who ends, who comes on, and the vessel's active
 * policies cancelled from that moment with their pro-rata return premium. With no new assured
 * the vessel is set to inactive.
 */
export default function VesselSoldModal({
  vesselId,
  vesselName,
  onClose,
  onDone,
  onError
}: {
  vesselId: string
  vesselName: string
  onClose: () => void
  /** With the cancellation endorsements to write next, if any */
  onDone: (endorse: EndorsementStart | null) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const [date, setDate] = useState(todayIso())
  const [time, setTime] = useState('12:00')
  const [name, setName] = useState(vesselName)
  const [current, setCurrent] = useState<VesselAssured[]>([])
  const [ending, setEnding] = useState<Set<string>>(new Set())
  const [entities, setEntities] = useState<Entity[]>([])
  const [roles, setRoles] = useState<AssuredRole[]>([])
  const [policies, setPolicies] = useState<SalePolicy[]>([])
  const [choices, setChoices] = useState<Record<string, PolicyChoice>>({})
  const [rows, setRows] = useState<NewOwnerRow[]>([newRow('Registered Owners'), newRow('Managers')])
  const [write, setWrite] = useState(true)
  const [saving, setSaving] = useState(false)
  /** The last look before it is recorded */
  const [checking, setChecking] = useState(false)
  /** The client who cancels ('' = not chosen yet): the policies of the others wait for theirs */
  const [askedBy, setAskedBy] = useState('')

  useEffect(() => {
    let alive = true
    void Promise.all([
      window.api.getVesselAssureds(vesselId),
      window.api.getEntities(),
      window.api.getAssuredRoles(),
      window.api.getVesselSalePolicies(vesselId)
    ]).then(async ([va, e, r, p]) => {
      if (!alive) return
      const list = asArray<VesselAssured>(va)
      setCurrent(list)
      setEnding(new Set(list.map((a) => a.id)))
      setEntities(asArray<Entity>(e))
      setRoles(asArray<AssuredRole>(r))
      const pols = asArray<SalePolicy>(p)
      setPolicies(pols)
      // Every policy is cancelled (with its DA / CA when it was made in the app). The NCB /
      // UPCC it was given is shown and reclaimed only when the user ticks it
      const next: Record<string, PolicyChoice> = {}
      for (const pol of pols) {
        let ncb = parseGivenText(pol.ncbText)
        let upcc = parseGivenText(pol.upccText)
        let instalments: PolicyChoice['instalments'] = dueInstalments(pol)
        if (pol.policyDocId) {
          try {
            const inst = await window.api.policyGetInstalments(pol.policyDocId)
            instalments = asArray<{
              instalmentNumber: number
              dueDate: string
              premiumAmount?: number | string | null
              amount?: number | string | null
              isNonRefundable?: boolean | number
            }>(inst).map((i) => ({
              instalmentNumber: i.instalmentNumber,
              dueDate: i.dueDate,
              premiumAmount: Number(i.premiumAmount ?? i.amount ?? 0) || 0,
              isNonRefundable: !!i.isNonRefundable
            }))
            const fromQ = pol.quotationId
              ? await givenFromQuotation(pol.quotationId, vesselId)
              : null
            if (fromQ) ({ ncb, upcc } = fromQ)
          } catch {
            /* the policy's own values stay */
          }
        }
        next[keyOf(pol)] = {
          action: hadEnded(pol) ? 'leave' : cancelAction(pol),
          reclaim: false,
          refundNR: false,
          reclaimBasis: 'onRisk',
          commission: Number(pol.commissionPercent) > 0 ? String(pol.commissionPercent) : '',
          ncb: asField(ncb),
          upcc: asField(upcc),
          premiumIsBefore: premiumIsBefore(pol),
          instalments
        }
      }
      if (alive) setChoices(next)
    })
    return () => {
      alive = false
    }
  }, [vesselId])

  const patch = (key: string, change: Partial<NewOwnerRow>): void =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)))
  const choose = (key: string, change: Partial<PolicyChoice>): void =>
    setChoices((c) => ({ ...c, [key]: { ...c[key], ...change } }))

  const resultOf = (p: SalePolicy): CancellationResult | null => {
    const c = choices[keyOf(p)]
    if (!c || c.action === 'plain' || c.action === 'wait') return null
    return returnFor(p, c, date, time)
  }

  const clients = [...new Set(policies.filter((p) => !hadEnded(p)).map(clientName))]
  const mustAsk = clients.length > 1
  /** "Broker: Hull H..., War W..." */
  const clientLabel = (client: string): string =>
    `${client || 'The client of the policy without a name'}: ${policies
      .filter((p) => !hadEnded(p) && clientName(p) === client)
      .map((p) => `${p.typeName || 'Policy'} ${p.policyNumber || '(no number)'}`)
      .join(', ')}`
  const chooseClient = (client: string): void => {
    setAskedBy(client)
    if (client)
      setChoices((all) => {
        const next = { ...all }
        for (const p of policies) {
          const c = next[keyOf(p)]
          if (!c || hadEnded(p)) continue
          const cancels = client === ALL || client === `c:${clientName(p)}`
          // One made in the app without a record on the vessel cannot wait: it is left
          next[keyOf(p)] = {
            ...c,
            action: cancels ? cancelAction(p) : p.vesselPolicyId ? 'wait' : 'leave'
          }
        }
        return next
      })
  }

  const filled = rows.filter((r) => r.text.trim() && r.role.trim())
  const toCancel = policies.filter((p) => {
    const a = choices[keyOf(p)]?.action
    return !!a && a !== 'leave' && a !== 'wait'
  })
  const waiting = policies.filter((p) => choices[keyOf(p)]?.action === 'wait')
  // Their cancellation endorsement is written next; one made in the app only when it is asked for
  const typed = toCancel.filter(
    (p) =>
      p.vesselPolicyId &&
      hasRealPolicyNumber(p.policyNumber || '') &&
      !(p.policyDocId && choices[keyOf(p)]?.action === 'quiet')
  )
  // A DA / CA needs an amount: missing premium / dates, or a reclaim above the return, stop it
  const blocked = toCancel.filter((p) => {
    if (choices[keyOf(p)]?.action !== 'advice') return false
    const r = resultOf(p)
    // Nothing back because the premium left is non-refundable: the endorsement still goes out
    return !((r?.returnPremium || 0) > 0) && !((r?.nonRefundableHeld || 0) > 0)
  })
  // Through a broker: the commission is needed for the credit advice, unless the policy has none
  const noCommission = toCancel.filter(
    (p) =>
      needsCommission(p) &&
      choices[keyOf(p)]?.action !== 'plain' &&
      !(parseFloat(choices[keyOf(p)]?.commission || '') > 0)
  )
  const nothing =
    ending.size === 0 &&
    filled.length === 0 &&
    name.trim() === vesselName &&
    toCancel.length === 0 &&
    waiting.length === 0

  /** What is stopped before the last look */
  const problem = (): string =>
    noCommission.length > 0
      ? `Enter the broker's commission for ${noCommission.map((p) => p.policyNumber || p.typeName).join(', ')}`
      : blocked.length > 0
        ? `No return premium for ${blocked.map((p) => p.policyNumber || p.typeName).join(', ')}: check its premium and dates, or cancel it without DA/CA`
        : ''
  const labelOf = (p: SalePolicy): string => `${p.typeName || 'Policy'} ${p.policyNumber}`.trim()
  const summary = (): { title: string; lines: string[] }[] => {
    const leaving = current.filter((a) => ending.has(a.id))
    const left = policies.filter((p) => !toCancel.includes(p) && !waiting.includes(p))
    return [
      {
        title: 'Vessel',
        lines: [
          name.trim() === vesselName
            ? `The name stays ${vesselName}`
            : `${vesselName} becomes ${name.trim()}`,
          ...(filled.length ? [] : [waiting.length ? 'Active while a policy waits' : 'Inactive'])
        ]
      },
      { title: 'Leave', lines: leaving.map((a) => `${a.entityName} (${a.role})`) },
      { title: 'Come', lines: filled.map((r) => `${r.text.trim()} (${r.role.trim()})`) },
      {
        title: `Cancelled from ${formatDate(date)} ${time}`,
        lines: toCancel.map((p) => {
          const back = resultOf(p)?.returnPremium
          return `${labelOf(p)}: ${
            choices[keyOf(p)]?.action === 'plain'
              ? 'without calculation'
              : back
                ? `return premium ${p.currency || 'USD'} ${money(back)}`
                : 'no return premium'
          }`
        })
      },
      {
        title: 'Stay active, waiting for their broker or client',
        lines: waiting.map((p) => `${labelOf(p)}${p.brokerName ? ` (${p.brokerName})` : ''}`)
      },
      { title: 'Not touched', lines: left.map(labelOf) }
    ].filter((g) => g.lines.length > 0)
  }

  const submit = async (): Promise<void> => {
    if (!date || !time || !name.trim() || nothing || (mustAsk && !askedBy)) return
    if (problem()) return onError(problem())
    setSaving(true)
    try {
      // A new owner is usually a new company: created as in Add Assured, with its sanctions check
      const newAssureds: { entityId: string; role: string }[] = []
      for (const r of filled) {
        let entityId = r.entityId
        if (!entityId) {
          const typed = r.text.trim()
          const known = entities.find((e) => e.name.toLowerCase() === typed.toLowerCase())
          if (known) entityId = known.id
          else {
            const scan = await OfacService.checkNewRecord(typed)
            if (scan.warning) onError(scan.warning)
            const created = await window.api.addEntity({
              name: typed,
              type: 'company',
              ...scan.fields
            })
            entityId = created.id
          }
        }
        newAssureds.push({ entityId, role: r.role.trim() })
      }
      const when = cancellationWhen(date, time)
      const cancellations: SaleCancellation[] = toCancel.map((p) => {
        const c = choices[keyOf(p)]
        const res = resultOf(p)
        const cur = p.currency || 'USD'
        const advice = c.action === 'advice' && !!p.policyDocId
        const note =
          `Cancelled ${formatDate(date)} ${time}: vessel sold.` +
          returnNote(res, c, cur) +
          (advice && !typed.includes(p) ? ' DA/CA issued.' : '')
        return {
          vesselPolicyId: p.vesselPolicyId,
          policyDocId: p.policyDocId,
          issueAdvice: advice,
          endorsementLater: typed.includes(p),
          effectiveDate: date,
          returnPremium: res?.returnPremium || 0,
          currency: cur,
          commissionPercent: parseFloat(c.commission) || 0,
          annualPremium: Number(p.premium) || null,
          instalments: res?.instalments || [],
          endorsementContent:
            `<p>It is hereby agreed that, following the sale of the vessel, the above-mentioned policy is cancelled effective ${when}.</p>` +
            (res ? reclaimSentence(res, cur) : ''),
          note,
          label: `${p.typeName || 'Policy'} ${p.policyNumber || ''}`.trim()
        }
      })
      await window.api.applyVesselSale(vesselId, {
        date,
        time,
        newName: name.trim(),
        endAssuredIds: [...ending],
        newAssureds,
        policyIds: [],
        cancellations,
        waiting: waiting.map((p) => String(p.vesselPolicyId)),
        // A vessel with a policy still running stays active
        deactivateVessel: newAssureds.length === 0 && waiting.length === 0
      })
      onDone(
        write && typed.length
          ? {
              policyIds: typed.map((p) => String(p.vesselPolicyId)),
              date,
              // The page is headed by the vessel as it was
              before: { name: vesselName },
              cancel: {
                reason: SOLD_REASON,
                time,
                returns: Object.fromEntries(
                  typed.map((p) => [
                    String(p.vesselPolicyId),
                    creditFor(p, choices[keyOf(p)], resultOf(p))
                  ])
                )
              }
            }
          : null
      )
    } catch (e) {
      onError((e instanceof Error && e.message) || 'Could not record the sale')
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`Vessel sold: ${vesselName}`}
      onClose={onClose}
      width={860}
      guard
      footer={
        <>
          <button
            className="btn-secondary"
            onClick={checking ? () => setChecking(false) : onClose}
            disabled={saving}
          >
            {checking ? 'Back' : 'Cancel'}
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              if (checking) return void submit()
              if (problem()) return onError(problem())
              setChecking(true)
            }}
            disabled={saving || !date || !time || !name.trim() || nothing || (mustAsk && !askedBy)}
            title={
              !date || !time
                ? 'Enter the date and the time of the sale first'
                : !name.trim()
                  ? 'Type the name of the vessel first'
                  : nothing
                    ? 'Nothing changes yet: choose what happens to the policies or the companies'
                    : mustAsk && !askedBy
                      ? 'Say who asked for the cancellation first'
                      : undefined
            }
          >
            {checking ? 'Record sale' : 'Check and record'}
          </button>
        </>
      }
    >
      {checking && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.88rem' }}>
          {summary().map((g) => (
            <div key={g.title}>
              <b>{g.title}</b>
              {g.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          ))}
          <p className="muted" style={{ margin: 0 }}>
            It can be undone from the Actions menu of the vessel.
          </p>
        </div>
      )}
      <div style={{ display: checking ? 'none' : 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="form-grid cols-3">
          <Field label="Date of sale" required>
            <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time of sale" required hint="In the policies' time zone">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Vessel name" hint="Change it if the new owner renamed the vessel" required>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value.toUpperCase())}
              style={{ textTransform: 'uppercase' }}
            />
          </Field>
        </div>

        <div>
          <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: '8px' }}>
            Current assureds that end
          </div>
          {current.length === 0 && (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              No assureds on this vessel.
            </div>
          )}
          {current.map((a) => (
            <label
              key={a.id}
              style={{ display: 'flex', gap: '8px', padding: '4px 0', fontSize: '0.88rem' }}
            >
              <input
                type="checkbox"
                checked={ending.has(a.id)}
                onChange={(e) =>
                  setEnding((s) => {
                    const next = new Set(s)
                    if (e.target.checked) next.add(a.id)
                    else next.delete(a.id)
                    return next
                  })
                }
              />
              <span>
                {a.entityName} <span style={{ color: 'var(--text-secondary)' }}>({a.role})</span>
              </span>
            </label>
          ))}
        </div>

        <div>
          <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: '8px' }}>
            New assureds
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {rows.map((r) => (
              <div key={r.key} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <div style={{ flex: '0 0 220px' }}>
                  <Combobox
                    options={roles}
                    getKey={(o) => o.id}
                    getLabel={(o) => o.name}
                    value={r.role}
                    onInputChange={(role) => patch(r.key, { role })}
                    onSelect={(o) => patch(r.key, { role: o.name })}
                    autoHighlight={false}
                    hideWhenEmpty
                    aria-label="Role"
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Combobox
                    options={entities}
                    getKey={(o) => o.id}
                    getLabel={(o) => o.name}
                    value={r.text}
                    onInputChange={(text) => patch(r.key, { text, entityId: null })}
                    onSelect={(o) => patch(r.key, { text: o.name, entityId: o.id })}
                    autoHighlight={false}
                    hideWhenEmpty
                    placeholder="Search, or type a new company..."
                    aria-label={`Company for ${r.role || 'this role'}`}
                  />
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-icon"
                  aria-label="Remove this row"
                  onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn-secondary btn-sm"
            style={{ marginTop: '8px' }}
            onClick={() => setRows((list) => [...list, newRow('')])}
          >
            <Plus size={13} /> Add another
          </button>
          {filled.length === 0 && (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
              {waiting.length
                ? 'No new assured: the vessel becomes inactive when its last policy is cancelled.'
                : 'No new assured: the vessel will be set to inactive.'}
            </div>
          )}
        </div>

        {policies.length > 0 && (
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>Active policies</div>
            <div
              style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '2px 0 8px' }}
            >
              Cancelled from {formatDate(date)} {time}. The return premium is pro-rata over the
              policy&apos;s own period, to the hour: the time of sale counts.
            </div>
            {mustAsk && (
              <Field
                label="Who cancels?"
                required
                hint="The policies of the others stay active until they cancel too, from the day they give"
              >
                <select value={askedBy} onChange={(e) => chooseClient(e.target.value)}>
                  <option value="">Choose...</option>
                  {clients.map((c) => (
                    <option key={c} value={`c:${c}`}>
                      {clientLabel(c)}
                    </option>
                  ))}
                  <option value={ALL}>All of them</option>
                </select>
              </Field>
            )}
            <div
              style={{
                display: mustAsk && !askedBy ? 'none' : 'flex',
                flexDirection: 'column',
                gap: '8px',
                marginTop: mustAsk ? '10px' : 0
              }}
            >
              {policies.map((p) => (
                <SalePolicyCard
                  key={keyOf(p)}
                  policy={p}
                  choice={choices[keyOf(p)]}
                  result={resultOf(p)}
                  saleAt={atTime(date, time)}
                  onChange={(change) => choose(keyOf(p), change)}
                />
              ))}
            </div>
            {typed.length > 0 && !(mustAsk && !askedBy) && (
              <label className="end-check" style={{ marginTop: '10px' }}>
                <input
                  type="checkbox"
                  checked={write}
                  onChange={(e) => setWrite(e.target.checked)}
                />
                <span>
                  Write the cancellation endorsement of{' '}
                  {typed.map((p) => `${p.typeName || ''} ${p.policyNumber}`.trim()).join(', ')} next
                </span>
              </label>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** One active policy: its period and premium, what happens to it, and its return premium */
function SalePolicyCard({
  policy: p,
  choice: c,
  result: res,
  saleAt,
  onChange
}: {
  policy: SalePolicy
  /** Sale date and time, "YYYY-MM-DDTHH:MM" */
  saleAt: string
  choice: PolicyChoice | undefined
  result: CancellationResult | null
  onChange: (change: Partial<PolicyChoice>) => void
}): React.JSX.Element {
  const cur = p.currency || 'USD'
  const label = p.policyNumber || 'No number'
  const ended = !!p.expiryDate && atTime(p.expiryDate, p.expiryTime) <= saleAt
  const at = (d: string | null, t: string | null, none: string): string =>
    d ? `${formatDate(d)}${p.policyDocId ? ` ${t || '12:00'}` : ''}` : none
  return (
    <div
      style={{
        border: 'var(--glass-border)',
        borderRadius: '8px',
        padding: '10px 12px',
        opacity: c?.action === 'leave' ? 0.6 : 1
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: '12px',
          alignItems: 'center',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ fontSize: '0.88rem' }}>
          <span style={{ fontWeight: 600 }}>{p.typeName || 'Policy'}</span>{' '}
          <span className="mono">{label}</span>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {at(p.inceptionDate, p.inceptionTime, 'no inception date')} to{' '}
            {at(p.expiryDate, p.expiryTime, 'no end date')}
            {' · '}
            {p.premium ? `annual premium ${cur} ${money(Number(p.premium))}` : 'no premium'}
            {p.policyDocId ? '' : ' · entered on the vessel'}
            {p.brokerName && ` · ${p.brokerName}`}
          </div>
          {ended && (
            <div style={{ fontSize: '0.8rem', color: 'var(--warning, var(--text-secondary))' }}>
              Ended before the sale (still marked active)
            </div>
          )}
        </div>
        <select
          aria-label={`On policy ${label}`}
          value={c?.action || 'leave'}
          onChange={(e) => onChange({ action: e.target.value as SaleAction })}
          disabled={!c}
        >
          {p.policyDocId && <option value="advice">Cancel and issue DA/CA</option>}
          <option value="quiet">{p.policyDocId ? 'Cancel without DA/CA' : 'Cancel'}</option>
          <option value="plain">Cancel without calculation</option>
          {p.vesselPolicyId && <option value="wait">Wait for its broker or client</option>}
          <option value="leave">Leave as is</option>
        </select>
      </div>
      {c && c.action !== 'leave' && (
        <div style={{ marginTop: '8px', fontSize: '0.84rem' }}>
          {c.action === 'wait' ? (
            <span className="muted">
              Stays active, with a reminder, until {p.brokerName || 'its broker or client'} cancels.
            </span>
          ) : c.action === 'plain' ? (
            <span className="muted">
              No return premium: the policy&apos;s notes say it was not calculated.
            </span>
          ) : (
            <ReturnPremium
              policy={p}
              choice={c}
              result={res}
              date={saleAt.slice(0, 10)}
              time={saleAt.slice(11, 16)}
              onChange={onChange}
            />
          )}
        </div>
      )}
    </div>
  )
}
