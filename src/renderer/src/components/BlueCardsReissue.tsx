import { needsPermission } from '../../../shared/requests'
import { useEffect, useMemo, useState } from 'react'
import { CreditCard, Loader2 } from 'lucide-react'
import {
  blueCardNumber,
  blueCardRef,
  blueCardReplaces,
  type BlueCardVessel
} from '../../../shared/blueCards'
import { localTodayISO } from '../../../shared/renewal'
import type { PolicyBlueCardInput } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  cardChanges,
  dateOfChange,
  defaultPort,
  hasLeft,
  hasRatified,
  needsAuthority,
  placeOfNewCard,
  type CardOwner
} from '../utils/blueCards'
import {
  loadCardsToRenew,
  makeCardFiles,
  type CardRecord,
  type CardsToRenew,
  type CardToRenew
} from '../utils/blueCardSource'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { useOwnerCheck } from './useOwnerCheck'
import { usePolicyFolder } from './usePolicyFolder'
import { Combobox, DateInput, Field, Modal, Spinner } from './ui'

interface Row extends CardToRenew {
  on: boolean
  /** The company it names now; null = the one of the card it replaces */
  owner: CardOwner | null
  flagId: string
  /** Of a card made outside the app: which one it replaces (0 = none, null = not said yet) */
  suffix: number | null
  issuedOn: string
  /** Typed; '' = when the old one ended, or the policy */
  end: string
}

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

const isMlc = (r: Row): boolean => r.card.cardType.startsWith('MLC')
const TITLES: Record<string, string> = {
  BBC: 'BBC: Bunker oil',
  WRC: 'WRC: Wreck removal',
  'MLC4.2': "MLC 4.2: Shipowners' liability",
  'MLC2.5.2': 'MLC 2.5.2: Repatriation'
}
/** The first card of its type: it covers the whole period of the policy */
const isFirst = (r: Row): boolean => r.source !== 'app' && !r.suffix

/**
 * New blue cards from a day on, each cancelling and replacing the one before: the vessel changed
 * (flag, name, owner), or some of them are to name another company. They end when the old ones did,
 * unless another end is given (short cards made longer).
 * For a policy typed in Word (`record`) the old cards are read from the vessel's folder, and the
 * new ones are Word files beside them.
 */
export default function BlueCardsReissue({
  policyId,
  record,
  date: from,
  before,
  onDone,
  onClose
}: {
  /** A policy of the app, or the vessel's record of one typed in Word */
  policyId?: string
  record?: CardRecord
  /** The day of the change; without it, the one of the latest endorsement */
  date?: string
  /** The vessel before the change, when it is known */
  before?: BlueCardVessel
  onDone: () => void
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const [data, setData] = useState<CardsToRenew | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [date, setDate] = useState(from || '')
  /** One end for all the new cards; null = each keeps its own */
  const [end, setEnd] = useState<string | null>(null)
  const [port, setPort] = useState('')
  const [callSign, setCallSign] = useState('')
  const [saving, setSaving] = useState(false)
  const check = useOwnerCheck(record ? { recordId: record.id } : { policyId: policyId || '' })
  const place = usePolicyFolder(
    record?.id || '',
    data ? { id: data.vesselId, name: data.now.name || '' } : undefined
  )

  useEffect(() => {
    let live = true
    loadCardsToRenew(record ? { record } : { policyId: policyId || '' })
      .then((d) => {
        if (!live) return
        const { now, endorsements: changes, ports, owners } = d
        const flag = d.flags.find((f) => f.id === d.flagStateId)
        const old = d.cards.filter((c) => c.source !== 'none').map((c) => c.card)
        const day = from || dateOfChange(old, now, changes)
        // Nothing changed on the vessel: the user ticks the ones to replace
        const changed = !!day || old.some((c) => cardChanges(c, now).length > 0)
        setData(d)
        setRows(
          d.cards.map((c) => {
            const { card, source } = c
            const none = source === 'none'
            // The owner stays, unless an endorsement took it off the policy
            const left = hasLeft({ entityId: card.ownerEntityId, name: card.ownerName }, changes)
            return {
              ...c,
              on: changed && !none,
              owner: none
                ? owners[0] || null
                : left
                  ? owners.find((o) => o.id !== card.ownerEntityId) || null
                  : null,
              flagId: none
                ? needsAuthority(card.cardType) && hasRatified(flag, card.cardType)
                  ? d.flagStateId
                  : ''
                : placeOfNewCard(card, flag, ports, before?.flag).flagId,
              suffix: c.file?.suffix ?? null,
              issuedOn: card.issuedDate,
              end: ''
            }
          })
        )
        setPort(
          old.length ? placeOfNewCard(old[0], flag, ports, before?.flag).port : defaultPort(ports)
        )
        setDate(day || localTodayISO())
        setCallSign(now.callSign || '')
      })
      .catch((e) => {
        if (!live) return
        showError(messageOf(e, 'The blue cards could not be loaded'))
        onClose()
      })
    return () => {
      live = false
    }
    // Loaded once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyId, record?.id])

  const patch = (key: string, p: Partial<Row>): void =>
    setRows((l) => l.map((r) => (r.key === key ? { ...r, ...p } : r)))

  /** The two MLC cards name the same company, so they follow each other */
  const setOwner = (row: Row, owner: CardOwner | null): void =>
    setRows((l) =>
      l.map((r) =>
        r.key === row.key || (isMlc(row) && isMlc(r) && r.card.ownerName === row.card.ownerName)
          ? { ...r, owner }
          : r
      )
    )

  /** What the new card of each row is; a card that starts later keeps its own start */
  const news = useMemo(() => {
    if (!data) return []
    const used = [...data.used]
    return rows.map((r) => {
      const type = r.card.cardType
      const last = Math.max(
        r.suffix || 0,
        ...used.filter((u) => u.type === type).map((u) => u.suffix)
      )
      if (r.on) used.push({ type, suffix: last + 1 })
      const start = isFirst(r) ? data.from : r.card.inceptionDate
      const inception = isFirst(r) ? data.from || date : date > start ? date : start
      // The old one ends before: this is the next period, and replaces nothing
      const later = rows.some(
        (o) => o.key !== r.key && o.card.cardType === type && o.card.expiryDate > r.card.expiryDate
      )
      const follows = !isFirst(r) && !later && inception >= r.card.expiryDate
      return {
        ref: blueCardRef(blueCardNumber(data.number, last + 1, type), data.number, type),
        inception,
        follows,
        expiry: r.end || end || (follows ? data.to : r.card.expiryDate).slice(0, 10)
      }
    })
  }, [data, rows, date, end])

  const policyEnd = (data?.to || '').slice(0, 10)
  const ends = [...new Set(news.filter((_, i) => rows[i].on).map((n) => n.expiry))]
  const allEnds = ends.length ? ends : [...new Set(news.map((n) => n.expiry))]
  const endShown = end === '' ? '' : allEnds.length === 1 ? allEnds[0] : ''
  const endAll = (value: string): void => {
    setEnd(value)
    setRows((l) => l.map((r) => ({ ...r, end: '' })))
  }

  const problemOf = (ticked: (Row & { inception: string; expiry: string })[]): string => {
    if (!ticked.length) return 'Tick the cards to issue'
    if (!date) return 'Enter the date the new cards start on'
    if (end === '' && ticked.some((r) => !r.end)) return 'Enter the date the new cards end on'
    for (const r of ticked) {
      const type = r.card.cardType
      if (r.source !== 'app' && r.suffix === null)
        return `Say whether the ${type} card is the first one, or which one it replaces`
      if (r.source !== 'app' && r.suffix && !r.issuedOn)
        return `Enter the date the ${type} card it replaces was issued on`
      if (!r.expiry) return 'Enter the period on the vessel policy first'
      if (r.inception >= r.expiry)
        return record || end
          ? `The ${type} card would end on ${formatDate(r.expiry)}, before it starts: correct its end`
          : `The ${type} card ends on ${formatDate(r.expiry)}, before the new one starts: untick it`
      if (!(r.owner ? r.owner.name : r.card.ownerName || '').trim() && (r.owner || record))
        return `Enter the owner of the ${type} card`
      if (needsAuthority(type) && !r.flagId)
        return `Choose the state the ${type} card is addressed to`
      const state = data?.flags.find((f) => f.id === r.flagId)
      const kept = r.flagId === (r.card.addressedToFlagId || '') && r.card.addressedToName
      if (needsAuthority(type) && !kept && !state?.authorityName?.trim())
        return `${state?.name} has no maritime authority yet: enter it in Directory > Flag States, or choose another state for the ${type} card`
    }
    return record ? place.problem : ''
  }

  const save = async (): Promise<void> => {
    if (!data) return
    const ticked = rows.flatMap((r, i) => (r.on ? [{ ...r, ...news[i] }] : []))
    const problem = problemOf(ticked)
    if (problem) {
      showError(problem)
      return
    }
    setSaving(true)
    try {
      // Those the vessel does not have, and the old card did not have either
      const strangers = ticked.flatMap(({ owner, card, source }) => {
        const named =
          owner ||
          (source === 'word' ? { id: card.ownerEntityId || '', name: card.ownerName || '' } : null)
        return named && !data.owners.some((o) => o.id === named.id) ? [named] : []
      })
      if (!(await check.cleared(strangers))) {
        setSaving(false)
        return
      }
      // The cards print the vessel's own
      const sign = callSign.trim().toUpperCase()
      if (sign && sign !== (data.now.callSign || ''))
        ok(await window.api.updateVessel(data.vesselId, { callSign: sign }))
      const cards = ticked.map((r): PolicyBlueCardInput => {
        const { card, owner, flagId, inception, expiry, follows, source, file } = r
        const flag = data.flags.find((f) => f.id === flagId)
        const same = !!card.addressedToName && flagId === (card.addressedToFlagId || '')
        const outside = source !== 'app' && r.suffix ? r.suffix : 0
        const old = source === 'app' ? card.id : r.alsoReplaces
        const replaced = outside
          ? blueCardNumber(data.number, outside, card.cardType)
          : card.cardNumber
        return {
          cardType: card.cardType,
          replacesIds: old && !follows ? [old] : [],
          replacesOutside: outside
            ? {
                suffix: outside,
                issuedDate: r.issuedOn,
                inceptionDate: card.inceptionDate,
                expiryDate: card.expiryDate,
                ownerName: card.ownerName || '',
                vessel: card.issuedVessel || undefined,
                filePath: file?.path
              }
            : null,
          periodTime: data.time || null,
          inceptionDate: inception,
          expiryDate: expiry,
          ownerEntityId: owner ? owner.id : card.ownerEntityId,
          ownerName: owner ? owner.name.trim() : card.ownerName,
          ownerAddress: owner ? owner.address : card.ownerAddress,
          additionalOwners: card.additionalOwners.filter(
            (a) => !(owner?.id && a.entityId === owner.id) && !hasLeft(a, data.endorsements)
          ),
          portOfRegistry: port.trim(),
          addressedToFlagId: flagId,
          addressedToName: same ? card.addressedToName : flag?.authorityName,
          addressedToAddress: same ? card.addressedToAddress : flag?.authorityAddress,
          cancelReplaceText:
            isFirst(r) || follows
              ? null
              : blueCardReplaces(
                  blueCardRef(replaced, data.number, card.cardType),
                  formatDate(outside ? r.issuedOn : card.printedOn || card.issuedDate)
                )
        }
      })
      const issued = record
        ? await window.api.blueCardIssueForRecord(record.id, cards, before)
        : await window.api.policyIssueBlueCards(policyId || '', cards, before)
      const done =
        issued.length > 1 ? `${issued.length} new blue cards issued` : 'New blue card issued'
      if (record)
        try {
          const ids = issued.map((c) => (typeof c === 'string' ? c : c.id))
          await makeCardFiles(record, ids, place.chosen, place.when)
        } catch (e) {
          showError(
            `${done}, but without the Word files: ${messageOf(e, 'they could not be written')}. Make them from the list of the policy`
          )
          onDone()
          return
        }
      showSuccess(record ? `${done}. The Word files are in the folder of the policy` : done)
      onDone()
    } catch (e) {
      showError(messageOf(e, 'The blue cards were not issued'))
      setSaving(false)
    }
  }

  const flagName = data?.now.flag || ''
  const flag = data?.flags.find((f) => f.id === data.flagStateId)
  // A new flag gives a new call sign, often some days later
  const oldSign =
    !!data &&
    rows.some(({ card }) => {
      const was = card.issuedVessel || before
      return (
        !!was?.flag &&
        was.flag !== flagName &&
        (was.callSign || '') === callSign.trim().toUpperCase()
      )
    })

  return (
    <Modal
      title={data ? `New blue cards: ${data.number}` : 'New blue cards'}
      icon={<CreditCard size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={680}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
          <button
            className="btn-primary"
            disabled={!data || saving}
            title={!data ? 'Still loading, wait a moment' : undefined}
            onClick={() => void save()}
          >
            {saving && <Loader2 size={16} className="spin" />} Issue new cards
          </button>
        </>
      }
    >
      {!data ? (
        <Spinner />
      ) : (
        <>
          <p style={{ margin: '0 0 12px' }}>
            {[data.now.name, flagName].filter(Boolean).join(', ')}. Tick the cards to{' '}
            {record ? 'issue' : 'replace'}. The new ones cancel and replace the old ones. They end
            when the old ones did, unless you change it.
          </p>
          {data.notice && (
            <p className="scan-warning" role="alert">
              {/[.]$/.test(data.notice) ? data.notice : `${data.notice}.`} Check which cards the
              policy has already.
            </p>
          )}
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <Field label="New cards start on" required>
              <DateInput
                aria-label="New cards start on"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field
              label="New cards end on"
              required
              hint={
                policyEnd && allEnds.some((e) => e > policyEnd)
                  ? `After the end of the policy (${formatDate(policyEnd)})`
                  : end === null && allEnds.length > 1
                    ? 'Each one ends when the old one did'
                    : undefined
              }
            >
              <DateInput
                aria-label="New cards end on"
                value={endShown}
                onChange={(e) => endAll(e.target.value)}
              />
              {policyEnd && endShown !== policyEnd && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => endAll(policyEnd)}
                >
                  Until the end of the policy ({formatDate(policyEnd)})
                </button>
              )}
            </Field>
            <Field label="Port of registry">
              {data.ports.length > 1 ? (
                <select
                  aria-label="Port of registry"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                >
                  <option value="">Select port...</option>
                  {port && !data.ports.some((p) => p.name === port) && <option>{port}</option>}
                  {data.ports.map((p) => (
                    <option key={p.id}>{p.name}</option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label="Port of registry"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="Call sign"
              hint={
                oldSign
                  ? 'Still the one of the old flag. Correct it if the new one is known.'
                  : 'Kept on the vessel too'
              }
            >
              <input
                aria-label="Call sign"
                value={callSign}
                disabled={!hasPermission('vessels:edit')}
                title={hasPermission('vessels:edit') ? undefined : needsPermission('vessels:edit')}
                onChange={(e) => setCallSign(e.target.value.toUpperCase())}
              />
            </Field>
          </div>
          {check.panel}
          {rows.map((row, i) => {
            const { card, on, owner, flagId } = row
            return (
              <div key={row.key} className="bc-new">
                <label className="end-policy-name">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => patch(row.key, { on: e.target.checked })}
                  />
                  <span>
                    <b>{on ? news[i].ref : card.cardNumber || TITLES[card.cardType]}</b>
                    {on && (
                      <span className="muted">
                        {' '}
                        {formatDate(news[i].inception)} to {formatDate(news[i].expiry)}
                        {news[i].follows && ', after the one before'}
                      </span>
                    )}
                  </span>
                </label>
                {!on && row.source === 'none' && <span className="muted"> No card found</span>}
                {on && (
                  <div className="form-grid">
                    {row.source !== 'app' && (
                      <Field
                        label={news[i].follows ? 'The one before' : 'Replaces'}
                        required
                        hint={row.file ? `Read from ${row.file.file}` : undefined}
                      >
                        <select
                          aria-label={`The ${card.cardType} card replaces`}
                          value={row.suffix ?? ''}
                          onChange={(e) =>
                            patch(row.key, {
                              suffix: e.target.value === '' ? null : Number(e.target.value)
                            })
                          }
                        >
                          {row.suffix === null && <option value="">Choose...</option>}
                          {!row.file && <option value={0}>None: it is the first card</option>}
                          {[0, 1, 2, 3, 4].map((n) => {
                            const suffix = (row.file?.suffix || 1) + n
                            return (
                              <option key={suffix} value={suffix}>
                                {blueCardRef(
                                  blueCardNumber(data.number, suffix, card.cardType),
                                  data.number,
                                  card.cardType
                                )}
                              </option>
                            )
                          })}
                        </select>
                      </Field>
                    )}
                    {row.source !== 'app' && !!row.suffix && (
                      <Field label="Issued on" required>
                        <DateInput
                          aria-label={`The replaced ${card.cardType} card was issued on`}
                          value={row.issuedOn}
                          onChange={(e) => patch(row.key, { issuedOn: e.target.value })}
                        />
                      </Field>
                    )}
                    {record && (
                      <Field label="Ends on">
                        <DateInput
                          aria-label={`The ${card.cardType} card ends on`}
                          value={news[i].expiry}
                          onChange={(e) => patch(row.key, { end: e.target.value })}
                        />
                      </Field>
                    )}
                    <Field label="Owner">
                      <Combobox
                        aria-label={`Owner on the ${card.cardType} card`}
                        value={owner ? owner.name : card.ownerName || ''}
                        options={data.companies}
                        getKey={(o) => o.id}
                        getLabel={(o) => o.name}
                        getDetail={(o) => o.role}
                        autoHighlight={false}
                        hideWhenEmpty
                        onInputChange={(name) => setOwner(row, { id: '', name, address: '' })}
                        onSelect={(o) => setOwner(row, o)}
                      />
                      {owner && (
                        <>
                          <textarea
                            aria-label={`Address of the owner on the ${card.cardType} card`}
                            placeholder="Address"
                            rows={2}
                            value={owner.address || ''}
                            onChange={(e) => setOwner(row, { ...owner, address: e.target.value })}
                          />
                          {row.source !== 'none' && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() => setOwner(row, null)}
                            >
                              As before: {card.ownerName || 'none'}
                            </button>
                          )}
                        </>
                      )}
                      {!owner && row.source === 'word' && (
                        <span className="field-hint" style={{ whiteSpace: 'pre-line' }}>
                          {card.ownerAddress || 'No address was read'}
                        </span>
                      )}
                    </Field>
                    {needsAuthority(card.cardType) && (
                      <Field
                        label="Addressed to"
                        required
                        hint={
                          flag && !hasRatified(flag, card.cardType)
                            ? `${flag.name} has not ratified the convention: choose another state`
                            : undefined
                        }
                      >
                        <select
                          aria-label={`The ${card.cardType} card is addressed to`}
                          value={flagId}
                          onChange={(e) => patch(row.key, { flagId: e.target.value })}
                        >
                          <option value="">Select flag state...</option>
                          {data.flags
                            .filter((f) => hasRatified(f, card.cardType) || f.id === flagId)
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                                {f.authorityName ? ` (${f.authorityName})` : ''}
                              </option>
                            ))}
                        </select>
                      </Field>
                    )}
                  </div>
                )}
              </div>
            )
          })}
          {!rows.length && <p className="muted">The policy has no active blue card.</p>}
          {record && (
            <div className="form-section">
              <h4 className="form-section-title">Word files</h4>
              {place.block}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
