'use client'

import { useId, useState, type InputHTMLAttributes, type Ref } from 'react'
import { Check, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { isValidBdMobile } from '@/lib/checkout/phone'

interface AuthFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  /** Floats above the value once the field is focused or filled — never disappears. */
  label: string
  /** Quiet guidance under the field, e.g. password rules. */
  hint?: string
  /** Force the red state (form validation error). */
  invalid?: boolean
  /**
   * Tick the field once its value passes. Leave off when signing in: a tick on
   * a password there reads as "correct", which only the server can know.
   */
  confirmValid?: boolean
  /** Optional ref to the underlying input (phone step soft-focus). */
  inputRef?: Ref<HTMLInputElement>
}

function isAuthValueValid(type: string | undefined, value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (type === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
  // Same rule the signup form enforces on submit.
  if (type === 'password') return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value)
  if (type === 'tel') return isValidBdMobile(trimmed)
  return trimmed.length >= 2
}

export function AuthField({
  label,
  hint,
  className,
  type,
  invalid = false,
  confirmValid = false,
  value,
  defaultValue,
  placeholder,
  inputRef,
  ...props
}: AuthFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const [visible, setVisible] = useState(false)
  const isPassword = type === 'password'
  const inputType = isPassword && visible ? 'text' : type
  const rawValue = value ?? defaultValue ?? ''
  const stringValue = typeof rawValue === 'string' ? rawValue : String(rawValue)
  const valid = confirmValid && !invalid && isAuthValueValid(type, stringValue)

  return (
    <div
      className={cn(
        'auth-field',
        isPassword && 'auth-field--password',
        valid && 'auth-field--valid',
        invalid && 'auth-field--invalid',
      )}
    >
      <div className="auth-field__wrap">
        <input
          {...props}
          id={id}
          ref={inputRef}
          value={value}
          defaultValue={defaultValue}
          type={inputType}
          // A blank placeholder keeps :placeholder-shown honest for the floating label.
          placeholder={placeholder || ' '}
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? hintId : undefined}
          className={cn('auth-field__input', className)}
        />
        <label htmlFor={id} className="auth-field__label">
          {label}
        </label>

        {confirmValid ? (
          <span className="auth-field__tick" aria-hidden>
            <Check className="h-4 w-4" strokeWidth={2.4} />
          </span>
        ) : null}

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
              <EyeOff className="h-[1.15rem] w-[1.15rem]" strokeWidth={1.8} aria-hidden />
            ) : (
              <Eye className="h-[1.15rem] w-[1.15rem]" strokeWidth={1.8} aria-hidden />
            )}
          </button>
        ) : null}
      </div>

      {hint ? (
        <p id={hintId} className="auth-field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
