import { useEffect, useRef, useState } from 'react'
import { Calendar } from 'lucide-react'
import { dateToText, formatTyped, textToDate } from './dateText'

type Native = Omit<React.ComponentProps<'input'>, 'type' | 'value' | 'onChange' | 'onBlur' | 'ref'>
type DateEvent = { target: { value: string } }

/**
 * The date field used everywhere: always dd/mm/yyyy, whatever the date format of Windows (the
 * browser's own date field follows Windows). Type it (03122026, 3/12/26 or a pasted 2026-12-03)
 * or pick it in the calendar. The value is yyyy-mm-dd, '' = no date, as in a native date field.
 * Leaving the field with an unfinished or impossible date puts the earlier one back.
 *
 *   <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
 */
export default function DateInput({
  value,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  style,
  min,
  max,
  disabled,
  readOnly,
  ...rest
}: Native & {
  value: string | null | undefined
  onChange?: (e: DateEvent) => void
  /** Its target.value is the date too (yyyy-mm-dd), not the text shown */
  onBlur?: (e: DateEvent) => void
}): React.JSX.Element {
  const iso = String(value || '').slice(0, 10)
  const [text, setText] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pickerRef = useRef<HTMLInputElement>(null)
  // What was last passed on: a value changed from outside while typing wins over the typed text
  const sent = useRef(iso)
  // The date when the field was entered: back to it when the typed text is no date
  const before = useRef(iso)
  useEffect(() => {
    if (iso !== sent.current) {
      sent.current = iso
      setText(null)
    }
  }, [iso])

  const emit = (v: string): void => {
    if (v === sent.current) return
    sent.current = v
    onChange?.({ target: { value: v } })
  }
  const finish = (): void => {
    if (text !== null && text.trim()) {
      emit(textToDate(text, true) || before.current)
    }
    setText(null)
  }

  // The place of the field in its row goes to the wrapper, its look to the field itself
  const { width, flex, margin, marginTop, marginBottom, marginLeft, minWidth, maxWidth, ...look } =
    style || {}
  const editable = !disabled && !readOnly
  return (
    <span
      className="date-input"
      style={{ width, flex, margin, marginTop, marginBottom, marginLeft, minWidth, maxWidth }}
    >
      <input
        placeholder="dd/mm/yyyy"
        {...rest}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        size={10}
        disabled={disabled}
        readOnly={readOnly}
        style={look}
        value={text ?? dateToText(iso)}
        onChange={(e) => {
          const t = formatTyped(e.target.value, text ?? dateToText(iso))
          setText(t)
          if (!t.trim()) emit('')
          else {
            const d = textToDate(t)
            if (d) emit(d)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish()
          if (e.key === 'ArrowDown' && e.altKey && editable) {
            e.preventDefault()
            pickerRef.current?.showPicker()
          }
          onKeyDown?.(e)
        }}
        onFocus={(e) => {
          sent.current = iso
          before.current = iso
          onFocus?.(e)
        }}
        onBlur={() => {
          finish()
          onBlur?.({ target: { value: sent.current } })
        }}
      />
      {editable && (
        <button
          type="button"
          className="date-input-button"
          tabIndex={-1}
          aria-label="Open the calendar"
          title="Calendar (Alt+Down)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault()
            inputRef.current?.focus()
            pickerRef.current?.showPicker()
          }}
        >
          <Calendar size={14} />
        </button>
      )}
      <input
        ref={pickerRef}
        type="date"
        className="date-input-picker"
        tabIndex={-1}
        aria-hidden
        value={iso}
        min={min}
        max={max}
        disabled={!editable}
        onChange={(e) => {
          // A field that saves when it is left has to be entered first
          const picked = e.target.value
          inputRef.current?.focus()
          setText(null)
          before.current = picked
          emit(picked)
        }}
      />
    </span>
  )
}
