import { ChevronLeft, ChevronRight } from 'lucide-react'
import { StoryProgress } from './StoryProgress'

interface StoryNavProps {
  activeIndex: number
  count: number
  labels?: string[]
  onPrev: () => void
  onNext: () => void
  onSelect?: (index: number) => void
}

export function StoryNav({ activeIndex, count, labels, onPrev, onNext, onSelect }: StoryNavProps) {
  return (
    <div className="home-story-deck__nav">
      <button
        type="button"
        className="home-story-deck__arrow home-story-deck__arrow--prev"
        onClick={onPrev}
        aria-label="Previous story card"
      >
        <ChevronLeft strokeWidth={2} aria-hidden />
      </button>

      <StoryProgress activeIndex={activeIndex} count={count} labels={labels} onSelect={onSelect} />

      <button
        type="button"
        className="home-story-deck__arrow home-story-deck__arrow--next"
        onClick={onNext}
        aria-label="Next story card"
      >
        <ChevronRight strokeWidth={2} aria-hidden />
      </button>
    </div>
  )
}
