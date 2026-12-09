'use client'

import { type FormEvent, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check } from 'lucide-react'
import { AuthField } from '@/components/auth/AuthField'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'

export default function ForgotPasswordPageClient() {
  const searchParams = useSearchParams()
  // Signup phone step sends ?identifier=; older links may still use ?email=.
  const [email, setEmail] = useState(
    () => searchParams.get('identifier')?.trim() || searchParams.get('email')?.trim() || '',
  )
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const sent = Boolean(message)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    setMessage('')

    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })

      const data = (await response.json().catch(() => ({}))) as { message?: string; error?: string }

      if (!response.ok) {
        setError(data.error ?? 'Unable to send reset link. Please try again.')
        return
      }

      setMessage(
        data.message ??
          (email.includes('@')
            ? 'Reset link sent — check your email inbox'
            : 'Reset link sent to the email linked to this phone number'),
      )
    } catch {
      setError('Network error. Please check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-card">
      <div className="auth-step">
        <h1 className="auth-card__title">Forgot your password?</h1>
        <p className="auth-card__subtitle">We&apos;ll email you a link to choose a new one.</p>

        <form onSubmit={handleSubmit} className="auth-form">
          <AuthField
            required
            hideLabel
            type="text"
            name="username"
            label="Phone number or email"
            placeholder="Enter phone number or email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
              if (error) setError('')
            }}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            {...(error ? { error } : {})}
          />

          {message ? (
            <div className="auth-form__sent" role="status">
              <Check className="h-5 w-5" strokeWidth={2.2} aria-hidden />
              <p>{message}</p>
            </div>
          ) : null}

          <AuthSubmitButton loading={loading} loadingLabel="Sending…">
            {sent ? 'Resend link' : 'Send reset link'}
          </AuthSubmitButton>
          <Link href="/login" className="auth-secondary">
            Back to sign in
          </Link>
        </form>
      </div>
    </div>
  )
}
