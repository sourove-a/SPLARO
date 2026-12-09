'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { DcIcon } from '../DcIcon'

/**
 * Date field after Shopify admin's date picker: a field that opens a month
 * calendar in a popover, instead of the browser's own date box.
 *
 * Same value contract as `<input type="date">` — `YYYY-MM-DD`, or '' when
 * empty — so it drops in where a native date input was without changing what
 * the form saves.
 */

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const
const POP_WIDTH = 296
const POP_GAP = 6

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function fromIso(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

/** 9 Dec 2026 — how Shopify writes a date in a field. */
export function formatPickerDate(value: string | null | undefined): string {
  const d = fromIso(value)
  if (!d) return ''
  return `${d.getDate()} ${MONTHS[d.getMonth()]?.slice(0, 3)} ${d.getFullYear()}`
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
}

/** Six weeks of days covering `month`, starting on Sunday. */
function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const start = addDays(first, -first.getDay())
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

export function DcDatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = 'Select date',
  ariaLabel,
  disabled,
  clearable = true,
  id,
  style,
}: {
  value: string
  onChange: (value: string) => void
  min?: string | undefined
  max?: string | undefined
  placeholder?: string | undefined
  ariaLabel?: string | undefined
  disabled?: boolean | undefined
  /** Shows "Clear" in the popover. Off for dates a form cannot do without. */
  clearable?: boolean | undefined
  id?: string | undefined
  style?: CSSProperties | undefined
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const selected = fromIso(value)
  const [month, setMonth] = useState<Date>(() => selected ?? new Date())
  const [cursor, setCursor] = useState<Date>(() => selected ?? new Date())

  const todayIso = toIso(new Date())
  const outOfRange = useCallback(
    (iso: string) => Boolean((min && iso < min) || (max && iso > max)),
    [min, max],
  )

  const place = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const popHeight = popRef.current?.offsetHeight ?? 340
    let top = rect.bottom + POP_GAP
    if (top + popHeight > window.innerHeight - 8 && rect.top - popHeight - POP_GAP > 8) {
      top = rect.top - popHeight - POP_GAP
    }
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - POP_WIDTH - 8)
    setPos({ top, left })
  }, [])

  const openPicker = () => {
    if (disabled) return
    // Start on the chosen day, else today — moved inside min/max so the
    // keyboard never lands on a day that cannot be picked.
    let start = fromIso(value) ?? new Date()
    if (min && toIso(start) < min) start = fromIso(min) ?? start
    if (max && toIso(start) > max) start = fromIso(max) ?? start
    setMonth(new Date(start.getFullYear(), start.getMonth(), 1))
    setCursor(start)
    setOpen(true)
  }

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, month, place])

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (popRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    const onMove = () => place()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close(true)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, close, place])

  // Keyboard focus follows the cursor day.
  useEffect(() => {
    if (!open) return
    const btn = popRef.current?.querySelector<HTMLButtonElement>(`[data-day='${toIso(cursor)}']`)
    btn?.focus({ preventScroll: true })
  }, [open, cursor])

  const pick = (iso: string) => {
    if (outOfRange(iso)) return
    onChange(iso)
    close(true)
  }

  const moveCursor = (next: Date) => {
    setCursor(next)
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(next.getFullYear(), next.getMonth(), 1))
    }
  }

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const delta = step[event.key]
    if (delta !== undefined) {
      event.preventDefault()
      moveCursor(addDays(cursor, delta))
    }
  }

  const shiftMonth = (delta: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1))

  const label = formatPickerDate(value)
  const days = monthGrid(month)

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="dc-date-field"
        data-open={open ? 'true' : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}: ${label || 'not set'}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openPicker())}
        style={style}
      >
        <DcIcon name="icon-calendar" size={15} />
        <span className={label ? 'dc-date-field__value' : 'dc-date-field__placeholder'}>{label || placeholder}</span>
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popRef}
              className="dc-datepop"
              role="dialog"
              aria-label={ariaLabel ?? 'Choose a date'}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: POP_WIDTH }}
            >
              <div className="dc-datepop__head">
                <button type="button" className="dc-datepop__nav" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                  <DcIcon name="icon-chevron-left" size={16} />
                </button>
                <span className="dc-datepop__title">
                  {MONTHS[month.getMonth()]} {month.getFullYear()}
                </span>
                <button type="button" className="dc-datepop__nav" aria-label="Next month" onClick={() => shiftMonth(1)}>
                  <DcIcon name="icon-chevron-right" size={16} />
                </button>
              </div>

              <div className="dc-datepop__grid" role="grid" onKeyDown={onGridKey}>
                {WEEKDAYS.map((w) => (
                  <span key={w} className="dc-datepop__weekday" role="columnheader">
                    {w}
                  </span>
                ))}
                {days.map((d) => {
                  const iso = toIso(d)
                  const inMonth = d.getMonth() === month.getMonth()
                  const isCursor = iso === toIso(cursor)
                  return (
                    <button
                      key={iso}
                      type="button"
                      role="gridcell"
                      data-day={iso}
                      className="dc-datepop__day"
                      data-selected={iso === value ? 'true' : undefined}
                      data-today={iso === todayIso ? 'true' : undefined}
                      data-outside={inMonth ? undefined : 'true'}
                      aria-selected={iso === value}
                      aria-label={formatPickerDate(iso)}
                      tabIndex={isCursor ? 0 : -1}
                      disabled={outOfRange(iso)}
                      onClick={() => pick(iso)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          pick(iso)
                        }
                      }}
                    >
                      {d.getDate()}
                    </button>
                  )
                })}
              </div>

              <div className="dc-datepop__foot">
                <button
                  type="button"
                  className="dc-datepop__link"
                  disabled={outOfRange(todayIso)}
                  onClick={() => pick(todayIso)}
                >
                  Today
                </button>
                {clearable && value ? (
                  <button
                    type="button"
                    className="dc-datepop__link"
                    onClick={() => {
                      onChange('')
                      close(true)
                    }}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
