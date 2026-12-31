import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { EndorsementTemplate } from '../../../shared/types'
import {
  STAMPS_SETTING_KEY,
  stampsSetting,
  WORDING_CASES,
  type WordingCase
} from '../../../shared/endorsementPage'
import { useToast } from '../contexts/ToastContext'
import { asArray } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { DragHandle, Field, MoneyInput, moveInArray, useDragSort } from './ui'

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

function StampsCost(): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [amount, setAmount] = useState<number | null>(null)
  const saved = useRef<number | null>(null)
  useEffect(() => {
    let live = true
    void window.api.getSetting(STAMPS_SETTING_KEY).then((v) => {
      if (!live) return
      saved.current = stampsSetting(typeof v === 'string' ? v : null)
      setAmount(saved.current)
    })
    return () => {
      live = false
    }
  }, [])
  return (
    <div style={{ maxWidth: 320, marginBottom: 20 }}>
      <Field
        label="Cost of stamps on an endorsement (LL)"
        hint="Its Debit Advice is the last page of the endorsement when there is no premium to pay. Empty or 0: none"
      >
        <MoneyInput
          value={amount}
          showZero
          onChange={(v) => setAmount(v ?? 0)}
          onBlur={async (v) => {
            const next = Math.max(0, v || 0)
            const before = saved.current
            if (before === null || next === before) return
            saved.current = next
            try {
              await window.api.setSetting(STAMPS_SETTING_KEY, String(next))
              showSuccess('Cost of stamps saved')
            } catch (e) {
              saved.current = before
              showError(messageOf(e, 'The cost of stamps was not saved'))
            }
          }}
        />
      </Field>
    </div>
  )
}

/** The ways each case of an endorsement is worded; the first of a list is used by itself */
export default function EndorsementWordings(): React.JSX.Element {
  const { showError } = useToast()
  const [kind, setKind] = useState<WordingCase>('end_one')
  const [all, setAll] = useState<EndorsementTemplate[] | null>(null)

  const load = async (): Promise<void> => {
    const list = asArray(await window.api.endorsementGetTemplates())
    setAll(
      list
        .filter((t) => t.sectionKey.startsWith('end_'))
        .sort((a, b) => a.orderIndex - b.orderIndex)
    )
  }
  useEffect(() => {
    let live = true
    void window.api.endorsementGetTemplates().then((l) => {
      if (live)
        setAll(
          asArray(l)
            .filter((t) => t.sectionKey.startsWith('end_'))
            .sort((a, b) => a.orderIndex - b.orderIndex)
        )
    })
    return () => {
      live = false
    }
  }, [])

  const run = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work()
    } catch (e) {
      showError(messageOf(e, 'The wording was not saved'))
    }
    await load()
  }
  const list = (all || []).filter((t) => t.sectionKey === kind)
  const sort = useDragSort(list.length, (from, to) => {
    const next = moveInArray(list, from, to)
    setAll((a) => [...(a || []).filter((t) => t.sectionKey !== kind), ...next])
    void run(() => window.api.endorsementReorderTemplates(next.map((t) => t.id)))
  })
  const current = WORDING_CASES.find((c) => c.key === kind)

  return (
    <div>
      <StampsCost />
      <h4 style={{ fontSize: '0.85rem', margin: '0 0 8px' }}>Wordings of the endorsements</h4>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
        A new endorsement starts with the first wording of its case. The others are in a list there.
      </p>
      <div className="end-chips">
        {WORDING_CASES.map((c) => (
          <button
            key={c.key}
            className={`chip${c.key === kind ? ' active' : ''}`}
            onClick={() => setKind(c.key)}
          >
            {c.label}
            <span className="chip-count">
              {(all || []).filter((t) => t.sectionKey === c.key).length}
            </span>
          </button>
        ))}
      </div>
      {current?.hint && (
        <p className="field-hint" style={{ marginTop: 0 }}>
          Filled by the app: {current.hint}
        </p>
      )}
      {list.map((t, i) => (
        <div key={t.id} {...sort.rowProps(i)} className="end-saved">
          <DragHandle {...sort.handleProps(i, `Move ${t.name}`)} />
          <div>
            <input
              aria-label="Name of the wording"
              defaultValue={t.name}
              onBlur={(e) => {
                const name = e.target.value.trim()
                if (!name) e.target.value = t.name
                else if (name !== t.name)
                  void run(() => window.api.endorsementUpdateTemplate(t.id, { name }))
              }}
            />
            <textarea
              aria-label={`Text of ${t.name}`}
              rows={2}
              defaultValue={t.content}
              onBlur={(e) => {
                const content = e.target.value.trim()
                if (!content) e.target.value = t.content
                else if (content !== t.content)
                  void run(() => window.api.endorsementUpdateTemplate(t.id, { content }))
              }}
            />
            {i === 0 && kind !== 'end_paragraph' && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                The default
              </span>
            )}
          </div>
          <button
            className="btn-ghost btn-sm"
            title={
              list.length < 2 && kind !== 'end_paragraph'
                ? 'One wording has to stay'
                : 'Delete this wording'
            }
            aria-label={`Delete ${t.name}`}
            // One stays: without any the app would take its own again
            disabled={list.length < 2 && kind !== 'end_paragraph'}
            onClick={async () => {
              if (await confirmDialog(`Delete the wording "${t.name}"?`))
                await run(() => window.api.endorsementDeleteTemplate(t.id))
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        className="btn-secondary btn-sm"
        disabled={!all}
        title={!all ? 'Still loading, wait a moment' : undefined}
        onClick={() =>
          void run(() =>
            window.api.endorsementAddTemplate({
              name: 'New wording',
              sectionKey: kind,
              content: list[0]?.content || 'Text of the wording'
            })
          )
        }
      >
        <Plus size={14} /> Add a wording
      </button>
    </div>
  )
}
