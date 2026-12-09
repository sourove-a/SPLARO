'use client'

import { ArrowRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

interface AuthSubmitButtonProps {
  loading: boolean
  loadingLabel: string
  children: React.ReactNode
  type?: 'submit' | 'button'
  disabled?: boolean
  /** Compact pill with an arrow, for the footer of a step. */
  compact?: boolean
}

/**
 * Plain <button> — Framer motion opacity/hover on submit previously fought
 * auth CSS and could flash a white blank pill (white text on white bg).
 */
export function AuthSubmitButton({
  loading,
  loadingLabel,
  children,
  type = 'submit',
  disabled = false,
  compact = false,
}: AuthSubmitButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn('auth-submit auth-submit--primary', compact && 'auth-submit--compact')}
      data-no-press
      aria-busy={loading || undefined}
    >
      {loading ? (
        <>
          <Loader2 className="auth-submit__spinner h-4 w-4" strokeWidth={2.2} aria-hidden />
          <span>{loadingLabel}</span>
        </>
      ) : (
        <>
          <span>{children}</span>
          {compact ? (
            <ArrowRight className="auth-submit__arrow h-5 w-5" strokeWidth={2} aria-hidden />
          ) : null}
        </>
      )}
    </button>
  )
}
