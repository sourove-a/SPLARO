interface StoryProgressProps {
  activeIndex: number
  count: number
  /** Card titles, for each step's accessible name. */
  labels?: string[] | undefined
  onSelect?: ((index: number) => void) | undefined
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Segmented steps (Shopify-theme slider style): one bar per card, the active
 * one stretched and solid, each clickable, with a "02 / 06" counter.
 */
export function StoryProgress({ activeIndex, count, labels, onSelect }: StoryProgressProps) {
  const safeCount = Math.max(1, count)

  return (
    <div className="home-story-deck__progress-wrap">
      <div className="home-story-deck__steps" role="group" aria-label="Story cards">
        {Array.from({ length: safeCount }, (_, i) => {
          const active = i === activeIndex
          return (
            <button
              key={i}
              type="button"
              className={active ? 'home-story-deck__step is-active' : 'home-story-deck__step'}
              aria-label={`Show story ${i + 1} of ${safeCount}${labels?.[i] ? ` — ${labels[i]}` : ''}`}
              aria-current={active ? 'step' : undefined}
              onClick={() => onSelect?.(i)}
            >
              <span className="home-story-deck__step-bar" aria-hidden />
            </button>
          )
        })}
      </div>
      <span className="home-story-deck__counter" aria-hidden>
        <span className="home-story-deck__counter-now">{pad(activeIndex + 1)}</span>
        <span className="home-story-deck__counter-sep">/</span>
        {pad(safeCount)}
      </span>
    </div>
  )
}
