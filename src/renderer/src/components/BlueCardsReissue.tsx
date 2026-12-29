import { useEffect, useMemo, useState } from 'react'
import { CreditCard, Loader2 } from 'lucide-react'
import type {
  Entity,
  EntityAddress,
  FlagState,
  FlagStatePort,
  PolicyBlueCard,
  PolicyDocument,
  PolicyEndorsement
} from '../../../shared/types'
import {
  blueCardRef,
  blueCardReplaces,
  nextBlueCard,
  type BlueCardVessel
} from '../../../shared/blueCards'
import { localTodayISO } from '../../../shared/renewal'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  cardChanges,
  cardOwners,
  dateOfChange,
  defaultPort,
  hasLeft,
  hasRatified,
  needsAuthority,
  placeOfNewCard,
  type CardOwner
} from '../utils/blueCards'
import { formatDate } from '../utils/dateUtils'
import { asArray, ok } from '../utils/ipc'
import { useOwnerCheck } from './useOwnerCheck'
import { Combobox, DateInput, Field, Modal, Spinner } from './ui'

interface Row {
  card: PolicyBlueCard
  on: boolean
  /** The company it names now; null = the one of the card it replaces */
  owner: CardOwner | null
  flagId: string
}

interface Loaded {
  policy: PolicyDocument
  all: PolicyBlueCard[]
  flags: FlagState[]
  ports: FlagStatePort[]
  /** The vessel's assureds, the registered owner first */
  owners: CardOwner[]
  /** Those, then the rest of the Directory */
  companies: CardOwner[]
  endorsements: PolicyEndorsement[]
}

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

const isMlc = (r: Row): boolean => r.card.cardType.startsWith('MLC')

/**
 * New blue cards from a day on, each cancelling and replacing the one before: the vessel changed
 * (flag, name, owner), or some of them are to name another company. They end when the old ones did.
 */
export default function BlueCardsReissue({
  policyId,
  date: from,
  before,
  onDone,
  onClose
}: {
  policyId: string
  /** The day of the change; without it, the one of the latest endorsement */
  date?: string
  /** The vessel before the change, when it is known */
  before?: BlueCardVessel
  onDone: () => void
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const [data, setData] = useState<Loaded | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [date, setDate] = useState(from || '')
  const [port, setPort] = useState('')
  const [callSign, setCallSign] = useState('')
  const [saving, setSaving] = useState(false)
  const check = useOwnerCheck(policyId)

  useEffect(() => {
    let live = true
    const load = async (): Promise<void> => {
      const [policyRow, cards, flagRows, entities, addresses, endorsements] = await Promise.all([
        window.api.policyGetById(policyId),
        window.api.policyGetBlueCards(policyId),
        window.api.getFlagStates(),
        window.api.getEntities(),
        window.api.getEntityAddresses(),
        window.api.endorsementList(policyId)
      ])
      const policy = ok(policyRow)
      if (!policy) throw new Error('The policy was not found')
      const [assureds, portRows] = await Promise.all([
        window.api.getVesselAssureds(policy.vesselId),
        policy.flagStateId ? window.api.flagStateGetPorts(policy.flagStateId) : []
      ])
      if (!live) return
      const all = ok(cards)
      const flags = asArray<FlagState>(flagRows)
      const ports = asArray<FlagStatePort>(portRows)
      const books = [asArray<Entity>(entities), asArray<EntityAddress>(addresses)] as const
      const owners = cardOwners(asArray(assureds), ...books)
      const others = books[0].filter((e) => !owners.some((o) => o.id === e.id))
      const directory = cardOwners(
        others.map((e) => ({ entityId: e.id, role: '' })),
        ...books
      ).sort((a, b) => a.name.localeCompare(b.name))
      const flag = flags.find((f) => f.id === policy.flagStateId)
      const changes = asArray<PolicyEndorsement>(endorsements)
      const active = all.filter((c) => c.status === 'active')
      const now = { name: policy.vesselName, flag: policy.flagStateName, callSign: policy.callSign }
      const day = from || dateOfChange(active, now, changes)
      // Nothing changed on the vessel: the user ticks the ones to replace
      const changed = !!day || active.some((c) => cardChanges(c, now).length > 0)
      setData({
        policy,
        all,
        flags,
        ports,
        owners,
        companies: [
          ...owners.filter((o, i) => owners.findIndex((x) => x.id === o.id) === i),
          ...directory
        ],
        endorsements: changes
      })
      setRows(
        active.map((card) => ({
          card,
          on: changed,
          // The owner stays, unless an endorsement took it off the policy
          owner: hasLeft({ entityId: card.ownerEntityId, name: card.ownerName }, changes)
            ? owners.find((o) => o.id !== card.ownerEntityId) || null
            : null,
          flagId: placeOfNewCard(card, flag, ports, before?.flag).flagId
        }))
      )
      setPort(
        active.length
          ? placeOfNewCard(active[0], flag, ports, before?.flag).port
          : defaultPort(ports)
      )
      setDate(day || localTodayISO())
      setCallSign(policy.callSign || '')
    }
    load().catch((e) => {
      if (!live) return
      showError(messageOf(e, 'The blue cards could not be loaded'))
      onClose()
    })
    return () => {
      live = false
    }
    // Loaded once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyId])

  const patch = (id: string, p: Partial<Row>): void =>
    setRows((l) => l.map((r) => (r.card.id === id ? { ...r, ...p } : r)))

  /** The two MLC cards name the same company, so they follow each other */
  const setOwner = (row: Row, owner: CardOwner | null): void =>
    setRows((l) =>
      l.map((r) =>
        r.card.id === row.card.id ||
        (isMlc(row) && isMlc(r) && r.card.ownerName === row.card.ownerName)
          ? { ...r, owner }
          : r
      )
    )

  /** What the new card of each row is; a card that starts later keeps its own start */
  const news = useMemo(() => {
    if (!data) return []
    const used = data.all.map((c) => ({ type: c.cardType, number: c.cardNumber }))
    return rows.map(({ card, on }) => {
      const next = nextBlueCard(
        used.filter((u) => u.type === card.cardType).map((u) => u.number),
        data.policy.policyNumber,
        card.cardType
      )
      if (on) used.push({ type: card.cardType, number: next.cardNumber })
      return {
        ref: blueCardRef(next.cardNumber, data.policy.policyNumber, card.cardType),
        inception: date > card.inceptionDate ? date : card.inceptionDate
      }
    })
  }, [data, rows, date])

  const save = async (): Promise<void> => {
    if (!data) return
    const ticked = rows.flatMap((r, i) => (r.on ? [{ ...r, ...news[i] }] : []))
    const late = ticked.find((r) => r.inception >= r.card.expiryDate)
    const problem = !ticked.length
      ? 'Tick the cards to replace'
      : !date
        ? 'Enter the date the new cards start on'
        : late
          ? `The ${late.card.cardType} card ended on ${formatDate(late.card.expiryDate)}, before the new one starts: untick it`
          : ''
    const alone = ticked.find((r) => needsAuthority(r.card.cardType) && !r.flagId)
    const unnamed = ticked.find((r) => r.owner && !r.owner.name.trim())
    if (problem || alone || unnamed) {
      showError(
        problem ||
          (unnamed
            ? `Enter the owner of the ${unnamed.card.cardType} card`
            : `Choose the state the ${alone?.card.cardType} card is addressed to`)
      )
      return
    }
    setSaving(true)
    try {
      const strangers = ticked.flatMap(({ owner }) =>
        owner && !data.owners.some((o) => o.id === owner.id) ? [owner] : []
      )
      if (!(await check.cleared(strangers))) {
        setSaving(false)
        return
      }
      // The cards print the vessel's own
      const sign = callSign.trim().toUpperCase()
      if (sign && sign !== (data.policy.callSign || ''))
        ok(await window.api.updateVessel(data.policy.vesselId, { callSign: sign }))
      const numbers = await window.api.policyIssueBlueCards(
        policyId,
        ticked.map(({ card, owner, flagId, inception }) => {
          const flag = data.flags.find((f) => f.id === flagId)
          const same = flagId === (card.addressedToFlagId || '')
          return {
            cardType: card.cardType,
            replacesIds: [card.id],
            inceptionDate: inception,
            expiryDate: card.expiryDate,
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
            cancelReplaceText: blueCardReplaces(
              blueCardRef(card.cardNumber, data.policy.policyNumber, card.cardType),
              formatDate(card.printedOn || card.issuedDate)
            )
          }
        }),
        before
      )
      showSuccess(
        numbers.length > 1 ? `${numbers.length} new blue cards issued` : 'New blue card issued'
      )
      onDone()
    } catch (e) {
      showError(messageOf(e, 'The blue cards were not issued'))
      setSaving(false)
    }
  }

  const flagName = data?.policy.flagStateName || ''
  const flag = data?.flags.find((f) => f.id === data.policy.flagStateId)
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
      title="New blue cards"
      icon={<CreditCard size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={680}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
          <button className="btn-primary" disabled={!data || saving} onClick={() => void save()}>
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
            {[data.policy.vesselName, flagName].filter(Boolean).join(', ')}. Tick the cards to
            replace. The new ones start on this date, end when the old ones did, and cancel and
            replace them.
          </p>
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <Field label="New cards start on" required>
              <DateInput
                aria-label="New cards start on"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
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
                onChange={(e) => setCallSign(e.target.value.toUpperCase())}
              />
            </Field>
          </div>
          {check.panel}
          {rows.map((row, i) => {
            const { card, on, owner, flagId } = row
            return (
              <div key={card.id} className="bc-new">
                <label className="end-policy-name">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => patch(card.id, { on: e.target.checked })}
                  />
                  <span>
                    <b>{on ? news[i].ref : card.cardNumber}</b>
                    {on && (
                      <span className="muted">
                        {' '}
                        {formatDate(news[i].inception)} to {formatDate(card.expiryDate)}
                      </span>
                    )}
                  </span>
                </label>
                {on && (
                  <div className="form-grid">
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
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setOwner(row, null)}
                          >
                            As before: {card.ownerName || 'none'}
                          </button>
                        </>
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
                          onChange={(e) => patch(card.id, { flagId: e.target.value })}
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
        </>
      )}
    </Modal>
  )
}
