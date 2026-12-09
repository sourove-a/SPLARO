'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DcIcon } from '@/components/dc/DcIcon'

export type CategorySearchItem = {
  id: string
  label: string
  /** Where it lives, e.g. "Women" or "Kids › Girls Wear". */
  path: string
}

/**
 * Shopify's category field is one searchable box: type "saree" and pick
 * "Saree in Women". The menu tiles below stay for browsing; this is the
 * shortcut for people who already know the name.
 */
export function CategorySearch({
  items,
  selectedId,
  onPick,
}: {
  items: CategorySearchItem[]
  selectedId?: string
  onPick: (item: CategorySearchItem) => void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return items
      .filter((item) => `${item.label} ${item.path}`.toLowerCase().includes(q))
      // Names that start with the query first ("saree" before "half saree").
      .sort((a, b) => {
        const aStart = a.label.toLowerCase().startsWith(q) ? 0 : 1
        const bStart = b.label.toLowerCase().startsWith(q) ? 0 : 1
        return aStart - bStart || a.label.localeCompare(b.label)
      })
      .slice(0, 8)
  }, [items, query])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const pick = (item: CategorySearchItem) => {
    onPick(item)
    setQuery('')
    setOpen(false)
  }

  const showList = open && query.trim().length > 0

  return (
    <div className="dc-cat-search" ref={boxRef}>
      <span className="dc-cat-search__icon" aria-hidden>
        <DcIcon name="icon-search" size={15} />
      </span>
      <input
        className="dc-cat-search__input"
        value={query}
        placeholder="Search categories — e.g. saree, panjabi, sneakers"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search categories"
        aria-activedescendant={showList && matches[active] ? `${listId}-${matches[active].id}` : undefined}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!showList) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((i) => Math.min(i + 1, Math.max(matches.length - 1, 0)))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            const item = matches[active]
            if (item) {
              e.preventDefault()
              pick(item)
            }
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {showList ? (
        <div className="dc-cat-search__list" id={listId} role="listbox" aria-label="Categories">
          {matches.length === 0 ? (
            <span className="dc-cat-search__empty">No category called “{query.trim()}”.</span>
          ) : (
            matches.map((item, i) => (
              <button
                key={item.id}
                id={`${listId}-${item.id}`}
                type="button"
                role="option"
                aria-selected={i === active}
                className="dc-cat-search__option"
                data-current={item.id === selectedId ? 'true' : 'false'}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(item)}
              >
                <span className="dc-cat-search__name">{item.label}</span>
                <span className="dc-cat-search__path">in {item.path}</span>
                {item.id === selectedId ? <DcIcon name="icon-check" size={14} /> : null}
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
