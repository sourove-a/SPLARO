'use client'

import { useId, useState, type InputHTMLAttributes, type Ref } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

interface AuthFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'prefix'> {
  label: string
  /** Keep the label for assistive tech only — the step's heading already asks the question. */
  hideLabel?: boolean
  /** Fixed lead-in shown inside the field, e.g. the +88 dialling code. */
  lead?: string
  /** Quiet guidance under the field, e.g. password rules. */
  hint?: string
  /** Validation message. Turns the field red and replaces the hint. */
  error?: string
  inputRef?: Ref<HTMLInputElement>
}

export function AuthField({
  label,
  hideLabel = false,
  lead,
  hint,
  error,
  className,
  type,
  inputRef,
  ...props
}: AuthFieldProps) {
  const id = useId()
  const noteId = `${id}-note`
  const [visible, setVisible] = useState(false)
  const isPassword = type === 'password'
  const note = error || hint

  return (
    <div className={cn('auth-field', error && 'auth-field--invalid')}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'auth-field__label'}>
        {label}
      </label>

      <div className="auth-field__box">
        {lead ? (
          <span className="auth-field__lead" aria-hidden>
            {lead}
          </span>
        ) : null}
        <input
          {...props}
          id={id}
          ref={inputRef}
          type={isPassword && visible ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={cn('auth-field__input', className)}
        />
        {isPassword ? (
          <button
            type="button"
            className="auth-field__icon-btn"
            // Keep input focus — avoids scroll/layout jump when toggling visibility.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setVisible((next) => !next)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
          >
            {visible ? (
              <EyeOff className="h-5 w-5" strokeWidth={2} aria-hidden />
            ) : (
              <Eye className="h-5 w-5" strokeWidth={2} aria-hidden />
            )}
          </button>
        ) : null}
      </div>

      {note ? (
        <p
          id={noteId}
          className={error ? 'auth-field__error' : 'auth-field__hint'}
          role={error ? 'alert' : undefined}
        >
          {note}
        </p>
      ) : null}
    </div>
  )
}
