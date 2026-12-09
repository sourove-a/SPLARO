import Link from 'next/link'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { BagIcon } from '@/components/product/AddToBagIcon'

interface CartEmptyStateProps {
  onClose?: () => void
}

const DEPARTMENT_LINKS = [
  { label: 'Men', href: '/collections/men' },
  { label: 'Women', href: '/collections/women' },
  { label: 'Footwear', href: '/collections/footwear' },
  { label: 'Accessories', href: '/accessories' },
]

export function CartEmptyState({ onClose }: CartEmptyStateProps) {
  const closeProps = onClose ? { onClick: onClose } : {}

  return (
    <section className="cart-empty-state" aria-labelledby="empty-bag-title">
      <span className="cart-empty-state__icon" aria-hidden>
        <BagIcon size={24} strokeWidth={1.5} />
      </span>

      <h2 id="empty-bag-title" className="cart-empty-state__title">
        Your bag is empty
      </h2>
      <p className="cart-empty-state__description">
        Clothing, handcrafted footwear and accessories — all in one place.
      </p>

      <div className="cart-empty-state__actions">
        <Link href="/shop" {...closeProps} className="cart-empty-state__primary">
          Start shopping
        </Link>
        <Link href="/new-arrivals" {...closeProps} className="cart-empty-state__secondary">
          <span>New arrivals</span>
          <ArrowRight size={14} strokeWidth={1.9} aria-hidden />
        </Link>
      </div>

      <nav className="cart-empty-state__departments" aria-label="Shop by category">
        <p className="cart-empty-state__department-label">Shop by category</p>
        <ul className="cart-empty-state__department-list">
          {DEPARTMENT_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} {...closeProps} className="cart-empty-state__department">
                <span>{link.label}</span>
                <ChevronRight size={16} strokeWidth={1.7} className="cart-empty-state__dept-arrow" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  )
}
