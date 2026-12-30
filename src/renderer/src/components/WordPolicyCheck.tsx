import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ClipboardCheck, FileText, RefreshCw } from 'lucide-react'
import {
  lineKey,
  policiesOf,
  samePolicyNumber,
  type CheckLine,
  type WordFile,
  type WordPolicyCheck as SavedCheck,
  type WordPolicyFolder
} from '../../../shared/wordPolicy'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { asArray, ok } from '../utils/ipc'
import {
  checkWordPolicy,
  declarationLines,
  loadWordCheckContext,
  quotationsFor,
  type WordCheckContext
} from '../utils/wordPolicyCheck'
import VesselFolderAsk from './VesselFolderAsk'
import { Badge, EmptyState, Field, Modal, Spinner } from './ui'

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

const GROUPS: [CheckLine['group'], string][] = [
  ['papers', 'Number and vessel name'],
  ['vessel', 'Vessel'],
  ['insured', 'Insured'],
  ['period', 'Period'],
  ['money', 'Premium and amounts'],
  ['cover', 'Terms of the cover']
]

const at = (iso: string): string => {
  const d = new Date(iso)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`
}

const when = (c: SavedCheck): string =>
  `${formatDate(c.checkedAt.slice(0, 10))} ${c.checkedAt.slice(11)}`

/** "C:\Vessels\Example\2026 and C:\Vessels\Example\2027" */
const lookedIn = (p: WordPolicyFolder): string => {
  const years = (p.looked || []).filter(Boolean)
  return years.length === 0 ? p.folder! : years.map((y) => `${p.folder}\\${y}`).join(' and ')
}

interface Result {
  number: string
  files: WordFile[]
  failed: string[]
  quotations: Awaited<ReturnType<typeof quotationsFor>>['list']
  quotationId: string | null
  lines: CheckLine[]
  /** The record of this check */
  checkId?: string
}

/**
 * Before a policy written in Word is printed: read from the vessel's folder and held against the
 * quotation, the vessel and its own advices. Nothing in the folder is changed. Every check is kept.
 */
export default function WordPolicyCheck({
  vessel,
  number,
  onClose
}: {
  vessel: { id: string; name: string }
  /** The policy to open on; without one the last saved */
  number?: string
  onClose: () => void
}): React.JSX.Element {
  const { showError } = useToast()
  const [place, setPlace] = useState<WordPolicyFolder | null>(null)
  const [ctx, setCtx] = useState<WordCheckContext | null>(null)
  const [saved, setSaved] = useState<SavedCheck[]>([])
  const [failed, setFailed] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState<string[]>([])

  const save = useCallback(
    async (r: Result, fine: string[]): Promise<string> => {
      const q = r.quotations.find((x) => x.id === r.quotationId)
      const id = await window.api.wordPolicySaveCheck({
        id: r.checkId,
        vesselId: vessel.id,
        policyNumber: r.number,
        quotationId: r.quotationId,
        quotationRef: q?.referenceNumber || '',
        files: r.files.map((f) => ({ name: f.name, modified: f.modified })),
        lines: r.lines.filter((l) => l.level !== 'ok'),
        accepted: fine
      })
      setSaved(asArray<SavedCheck>(await window.api.wordPolicyChecks(vessel.id)))
      return id
    },
    [vessel.id]
  )

  /** `quotationId` undefined = the one that fits */
  const run = useCallback(
    async (
      context: WordCheckContext,
      number: string,
      quotationId: string | null | undefined,
      earlier: SavedCheck[]
    ): Promise<void> => {
      setBusy(true)
      setFailed('')
      try {
        const { files, failed: unread } = ok(await window.api.wordPolicyRead(vessel.id, number))
        const { list, suggested } = await quotationsFor(context, number, files)
        // Its own check first, else the one made while it was a draft
        const last =
          earlier.find((c) => c.policyNumber === number) ||
          earlier.find((c) => samePolicyNumber(c.policyNumber, number))
        const chosen =
          quotationId !== undefined
            ? quotationId
            : list.some((q) => q.id === last?.quotationId)
              ? last!.quotationId
              : suggested
        const lines = [
          ...(await checkWordPolicy(context, number, files, chosen)),
          ...(await declarationLines(context, number, files, chosen))
        ]
        const r = { number, files, failed: unread, quotations: list, quotationId: chosen, lines }
        // What was right as it is last time still is, as long as it says the same
        // (from the last check that had the line: another quotation may have been tried between)
        const mine = earlier.filter((c) => samePolicyNumber(c.policyNumber, number))
        const fine = lines
          .map(lineKey)
          .filter((k) =>
            mine.find((c) => c.lines.some((l) => lineKey(l) === k))?.accepted.includes(k)
          )
        setResult(r)
        setAccepted(fine)
        // With a file missing from it, it is not a check
        if (files.length > 0 && unread.length === 0)
          setResult({ ...r, checkId: await save(r, fine) })
      } catch (e) {
        setFailed(messageOf(e, 'The policy could not be checked'))
      } finally {
        setBusy(false)
      }
    },
    [vessel.id, save]
  )

  const load = useCallback(async (): Promise<void> => {
    setFailed('')
    try {
      const [folder, context, checks] = await Promise.all([
        window.api.wordPolicyList(vessel.id).then(ok),
        loadWordCheckContext(vessel.id),
        window.api.wordPolicyChecks(vessel.id)
      ])
      const earlier = asArray<SavedCheck>(checks)
      setPlace(folder)
      setCtx(context)
      setSaved(earlier)
      // The one worked on last
      const newest = folder.papers.some((p) => p.number === number)
        ? number
        : folder.papers[0]?.number
      if (newest) await run(context, newest, undefined, earlier)
    } catch (e) {
      setFailed(messageOf(e, 'The folder of the vessel could not be read'))
    }
  }, [vessel.id, number, run])
  useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  const numbers = useMemo(
    () => [...new Set((place?.papers || []).map((p) => p.number))],
    [place?.papers]
  )
  const lines = result?.lines || []
  const open = lines.filter((l) => l.level !== 'ok' && !accepted.includes(lineKey(l)))
  const wrong = open.filter((l) => l.level === 'diff').length
  const withPolicy = useMemo(
    () => policiesOf(result?.files || []).some((p) => p.parts.some((x) => x.kind === 'policy')),
    [result?.files]
  )
  const same = lines.filter((l) => l.level === 'ok')
  const earlier = saved.filter(
    (c) => result && samePolicyNumber(c.policyNumber, result.number) && c.id !== result.checkId
  )

  const toggle = async (l: CheckLine, fine: boolean): Promise<void> => {
    if (!result) return
    const next = fine ? [...accepted, lineKey(l)] : accepted.filter((k) => k !== lineKey(l))
    const was = accepted
    setAccepted(next)
    try {
      await save(result, next)
    } catch (e) {
      setAccepted(was)
      showError(messageOf(e, 'This was not saved'))
    }
  }
  const keepFolder = async (dir: string): Promise<void> => {
    await window.api.setVesselFolder(vessel.id, 'policies', dir)
    await load()
  }
  const choose = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(place?.suggestedFolder || undefined)
    if (!dir || typeof dir !== 'string') return
    try {
      await keepFolder(dir)
    } catch (e) {
      showError(messageOf(e, 'Could not use this folder'))
    }
  }

  return (
    <Modal
      title={`Check before signing: ${vessel.name}`}
      icon={<ClipboardCheck size={18} />}
      width={980}
      onClose={onClose}
      footer={
        <>
          {result && ctx && (
            <button
              className="btn-secondary"
              disabled={busy}
              onClick={() => void run(ctx, result.number, result.quotationId, saved)}
            >
              <RefreshCw size={14} /> Check again
            </button>
          )}
          <button className="btn-primary" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      {failed && (
        <div style={{ marginBottom: 14 }}>
          <p style={{ color: 'var(--danger)', margin: '0 0 8px' }}>{failed}</p>
          {!result && (
            <button className="btn-secondary" onClick={() => void load()}>
              Try again
            </button>
          )}
        </div>
      )}
      {!place && !failed && <Spinner />}
      {place && !place.folder && (
        <VesselFolderAsk
          vessel={vessel}
          suggested={place.suggestedFolder}
          onChoose={() => void choose()}
          onUse={keepFolder}
        />
      )}
      {place?.folder && numbers.length === 0 && (
        <EmptyState
          icon={<FileText size={28} />}
          title="No Word policy in the folder"
          text={`Looked in ${lookedIn(place)}. The name of a file starts with the policy number, or with its beginning for a draft (P2621).${
            place.others?.length ? ` Not read: ${place.others.slice(0, 6).join(', ')}.` : ''
          }`}
          action={
            <button className="btn-secondary" onClick={() => void choose()}>
              Choose another folder
            </button>
          }
        />
      )}
      {numbers.length > 0 && ctx && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {numbers.map((n) => (
              <button
                key={n}
                className={result?.number === n ? 'chip active' : 'chip'}
                aria-pressed={result?.number === n}
                disabled={busy}
                onClick={() => void run(ctx, n, undefined, saved)}
              >
                {n}
              </button>
            ))}
          </div>
          {busy && !result && <Spinner />}
          {result && (
            <div style={{ opacity: busy ? 0.55 : 1 }}>
              <div className="word-check-top">
                <div>
                  <div className="field-label">
                    Files read
                    {result.files[0] && ` in ${result.files[0].path.replace(/[\\/][^\\/]*$/, '')}`}
                  </div>
                  {result.files.map((f) => (
                    <button
                      key={f.name}
                      className="link-btn word-check-file"
                      title="Open in Word"
                      onClick={() =>
                        void window.api
                          .wordPolicyOpenFile(vessel.id, f.name)
                          .then(ok)
                          .catch((e) => showError(messageOf(e, 'The file could not be opened')))
                      }
                    >
                      {f.name} <span className="muted">saved {at(f.modified)}</span>
                    </button>
                  ))}
                  {result.failed.map((n) => (
                    <div key={n} style={{ color: 'var(--danger)', fontSize: '0.8rem' }}>
                      {n} could not be read. Close it in Word, then check again.
                    </div>
                  ))}
                </div>
                <Field
                  label="Quotation"
                  hint={
                    result.quotations.length === 0
                      ? 'None in the app: the terms and the premium are not compared'
                      : result.quotationId
                        ? undefined
                        : 'Choose one to compare the terms and the premium'
                  }
                >
                  <select
                    value={result.quotationId || ''}
                    disabled={busy || result.quotations.length === 0}
                    onChange={(e) => void run(ctx, result.number, e.target.value || null, saved)}
                  >
                    <option value="">None</option>
                    {result.quotations.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.referenceNumber}
                        {q.revisionNumber ? ` R${q.revisionNumber}` : ''} -{' '}
                        {formatDate(q.quotationDate || q.createdAt)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="word-check-sum" role="status">
                {result.failed.length > 0 && (
                  <strong style={{ color: 'var(--danger)' }}>
                    {result.failed.length === 1
                      ? '1 file was not checked.'
                      : `${result.failed.length} files were not checked.`}
                  </strong>
                )}
                {open.length === 0 && result.failed.length > 0 ? (
                  <span className="muted">Nothing wrong in the others</span>
                ) : open.length === 0 ? (
                  <>
                    <CheckCircle2 size={18} className="word-check-good" />
                    <strong>
                      {!withPolicy
                        ? 'Nothing wrong found. The policy itself is not in the folder, so only these files were compared with each other'
                        : result.quotationId
                          ? 'Everything matches'
                          : 'The files match each other and the vessel'}
                    </strong>
                  </>
                ) : (
                  <strong>
                    {wrong > 0 && `${wrong} to correct`}
                    {wrong > 0 && open.length > wrong && ', '}
                    {open.length > wrong && `${open.length - wrong} to look at`}
                  </strong>
                )}
              </div>

              {GROUPS.map(([group, title]) => {
                const own = lines
                  .filter((l) => l.group === group && l.level !== 'ok')
                  .sort((a, b) => Number(a.level === 'look') - Number(b.level === 'look'))
                if (own.length === 0) return null
                return (
                  <section key={group} style={{ marginBottom: 18 }}>
                    <h4 className="form-section-title">{title}</h4>
                    {own.map((l) => (
                      <Line
                        key={lineKey(l)}
                        line={l}
                        fine={accepted.includes(lineKey(l))}
                        disabled={busy || result.failed.length > 0}
                        onFine={(v) => void toggle(l, v)}
                      />
                    ))}
                  </section>
                )
              })}

              {same.length > 0 && (
                <details className="word-check-same">
                  <summary>{same.length} the same</summary>
                  <ul>
                    {same.map((l, i) => (
                      <li key={i}>
                        <span className="muted">{l.label.replace(/: the same$/, '')}</span> {l.says}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {earlier.length > 0 && !busy && (
                <details className="word-check-same">
                  <summary>
                    {earlier.length === 1 ? '1 earlier check' : `${earlier.length} earlier checks`},
                    last by {earlier[0].checkedBy} on {when(earlier[0])}
                  </summary>
                  <ul>
                    {earlier.map((c) => (
                      <li key={c.id}>
                        <strong>
                          {when(c)}, {c.checkedBy}
                        </strong>
                        {c.quotationRef && <span className="muted"> {c.quotationRef}</span>}
                        {c.lines.length === 0 && <div>Everything matched</div>}
                        {c.lines.map((l) => (
                          <div key={lineKey(l)}>
                            {l.label}, {l.where}
                            {c.accepted.includes(lineKey(l)) && (
                              <span className="muted"> (right as it is)</span>
                            )}
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

function Line({
  line,
  fine,
  disabled,
  onFine
}: {
  line: CheckLine
  fine: boolean
  disabled: boolean
  onFine: (v: boolean) => void
}): React.JSX.Element {
  return (
    <div className={`word-check-line${fine ? ' is-fine' : ''}`}>
      <div className="word-check-head">
        <Badge tone={line.level === 'diff' ? 'danger' : 'warning'}>
          {line.level === 'diff' ? 'Not the same' : 'Look'}
        </Badge>
        <strong>{line.label}</strong>
        <span className="muted">{line.where}</span>
        <label className="end-check">
          <input
            type="checkbox"
            checked={fine}
            disabled={disabled}
            onChange={(e) => onFine(e.target.checked)}
          />{' '}
          Right as it is
        </label>
      </div>
      <dl>
        <div>
          <dt>In the Word file</dt>
          <dd>{line.says || 'Not there'}</dd>
        </div>
        <div>
          <dt>Compared with</dt>
          <dd>{line.expected || 'Not there'}</dd>
        </div>
      </dl>
    </div>
  )
}
