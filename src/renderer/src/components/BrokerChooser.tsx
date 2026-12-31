import { useEffect, useMemo, useState } from 'react'
import { Handshake } from 'lucide-react'
import { looksLikeBroker, type BrokerCandidate } from '../../../shared/brokers'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { CheckList, Modal, Spinner } from './ui'

const isLikely = (c: BrokerCandidate): boolean => c.isBroker || looksLikeBroker(c)
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** "12 policies as broker (3 active), 2 as the client · Managers of vessels" */
const usedText = (c: BrokerCandidate): string =>
  [
    [
      c.asBroker
        ? `${count(c.asBroker, 'policy', 'policies')} as broker${c.active ? ` (${c.active} active)` : ''}`
        : 'no policy as broker',
      c.direct ? `${c.direct} as the client` : ''
    ]
      .filter(Boolean)
      .join(', '),
    c.roles.join(', ')
  ]
    .filter(Boolean)
    .join(' · ')

/**
 * Which companies are brokers: every company used as one so far, ticked once. The first time the
 * clear ones are ticked already; afterwards it shows what was chosen.
 */
export default function BrokerChooser({
  onClose,
  onSaved
}: {
  onClose: () => void
  /** The ids of all the brokers now */
  onSaved: (ids: string[]) => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [list, setList] = useState<BrokerCandidate[] | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    window.api
      .brokersCandidates()
      .then((r) => {
        const all = ok(r)
        const first = !all.some((c) => c.isBroker)
        setList(all)
        setTicked(all.filter((c) => (first ? looksLikeBroker(c) : c.isBroker)).map((c) => c.id))
      })
      .catch((err) => {
        showError((err instanceof Error && err.message) || 'The companies could not be read')
        onClose()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The likely ones first: the others are read one by one
  const options = useMemo(
    () => (list ? [...list].sort((a, b) => Number(isLikely(b)) - Number(isLikely(a))) : []),
    [list]
  )
  const first = !!list && !list.some((c) => c.isBroker)

  const save = async (): Promise<void> => {
    if (!list) return
    const on = list.filter((c) => !c.isBroker && ticked.includes(c.id)).map((c) => c.id)
    const off = list.filter((c) => c.isBroker && !ticked.includes(c.id)).map((c) => c.id)
    setSaving(true)
    try {
      if (on.length) await window.api.brokersSet(on, true)
      if (off.length) await window.api.brokersSet(off, false)
      showSuccess(`${count(ticked.length, 'broker', 'brokers')} chosen`)
      onSaved(ticked)
      onClose()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The brokers were not saved')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Choose the brokers"
      icon={<Handshake size={18} />}
      onClose={onClose}
      width={760}
      footer={
        <>
          <button className="btn-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={saving || !list} onClick={() => void save()}>
            {saving ? 'Saving...' : `Save ${count(ticked.length, 'broker', 'brokers')}`}
          </button>
        </>
      }
    >
      <p className="field-hint" style={{ margin: '0 0 12px' }}>
        Every company used as a broker so far. Tick the real brokers; the others stay companies, and
        their policies can be put right afterwards.
        {first && ' The clear ones are ticked already: check them.'}
      </p>
      {!list ? (
        <Spinner size={18} label="Reading the policies..." />
      ) : (
        <CheckList
          aria-label="Brokers"
          options={options}
          getKey={(c) => c.id}
          getLabel={(c) => c.name}
          getDetail={usedText}
          selected={ticked}
          onChange={setTicked}
          searchPlaceholder="Search a company..."
          maxHeight="52vh"
          emptyText="No company was used as a broker yet"
        />
      )}
    </Modal>
  )
}
