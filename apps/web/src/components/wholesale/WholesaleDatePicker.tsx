'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

function toKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function fromKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/**
 * Polaris-style date field: a white button that opens a month grid. Replaces the
 * browser's native date input, whose popup looks different on every OS.
 * Value is `YYYY-MM-DD` (local), empty string for none. Past days are disabled.
 */
export function WholesaleDatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  label,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label: string
}) {
  const today = useMemo(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate())
  }, [])
  const selected = value ? fromKey(value) : null
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => {
    const base = selected ?? today
    return new Date(base.getFullYear(), base.getMonth(), 1)
  })
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const days = useMemo(() => {
    const first = month.getDay()
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    const cells: Array<Date | null> = Array.from({ length: first }, () => null)
    for (let day = 1; day <= count; day += 1) {
      cells.push(new Date(month.getFullYear(), month.getMonth(), day))
    }
    return cells
  }, [month])

  const atCurrentMonth =
    month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth()
  const shown = selected
    ? selected.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : ''

  return (
    <div className="ws-date" ref={rootRef}>
      <button
        type="button"
        className="ws-input ws-date__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={shown ? `${label}: ${shown}` : label}
        onClick={() => {
          if (!open) setMonth(new Date((selected ?? today).getFullYear(), (selected ?? today).getMonth(), 1))
          setOpen((current) => !current)
        }}
      >
        <CalendarDays size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className={shown ? '' : 'ws-date__placeholder'}>{shown || placeholder}</span>
      </button>
      {value ? (
        <button
          type="button"
          className="ws-date__clear"
          aria-label="Clear date"
          onClick={() => onChange('')}
        >
          <X size={14} strokeWidth={2.2} />
        </button>
      ) : null}

      {open ? (
        <div className="ws-date__pop" role="dialog" aria-label={label}>
          <div className="ws-date__head">
            <button
              type="button"
              className="ws-date__nav"
              aria-label="Previous month"
              disabled={atCurrentMonth}
              onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <span className="ws-date__month">
              {month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
            </span>
            <button
              type="button"
              className="ws-date__nav"
              aria-label="Next month"
              onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="ws-date__grid" role="grid">
            {WEEKDAYS.map((day) => (
              <span key={day} className="ws-date__dow" aria-hidden="true">
                {day}
              </span>
            ))}
            {days.map((day, index) =>
              day ? (
                <button
                  key={toKey(day)}
                  type="button"
                  className={[
                    'ws-date__day',
                    value === toKey(day) ? 'ws-date__day--on' : '',
                    toKey(day) === toKey(today) ? 'ws-date__day--today' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={day < today}
                  aria-pressed={value === toKey(day)}
                  onClick={() => {
                    onChange(toKey(day))
                    setOpen(false)
                  }}
                >
                  {day.getDate()}
                </button>
              ) : (
                <span key={`pad-${index}`} />
              ),
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
