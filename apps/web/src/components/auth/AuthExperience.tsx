'use client'

import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Check } from 'lucide-react'
import { AuthField } from '@/components/auth/AuthField'
import { AuthModeSwitch } from '@/components/auth/AuthModeSwitch'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
import { useAuthShowMotion } from '@/lib/auth/auth-motion'
import { useSmoothHeight } from '@/lib/auth/use-smooth-height'
import { authFetch } from '@/lib/auth/auth-fetch'
import { invalidateAuthSessionReconcile } from '@/lib/api/session'
import { navigateAfterAuth, safeClientNavigate } from '@/lib/navigation/safe-client-navigate'
import { resolvePostAuthDestination } from '@/lib/auth/post-auth-destination'
import {
  buildSignupPhonePath,
  isSignupPhoneQuery,
} from '@/lib/auth/signup-phone-path'
import { loadCheckoutCustomerDraft } from '@/lib/checkout/customer-draft'
import { formatBdPhoneInput, getBdPhoneError, normalizeBdPhone } from '@/lib/checkout/phone'
import { useAuthStore } from '@/store/authStore'
import { useAuthGoogleBridge } from '@/components/auth/auth-google-bridge'
import { AuthGoogleGlassFooter } from '@/components/auth/AuthGoogleGlassFooter'
import { useStorefrontAuthConfig } from '@/hooks/useStorefrontAuthConfig'

type AuthMode = 'login' | 'signup'
type AuthStep = 'form' | 'google-phone'

function useAuthMode(): AuthMode {
  const pathname = usePathname()
  return pathname === '/signup' ? 'signup' : 'login'
}

/** Field an error belongs to — null when it is about the attempt as a whole. */
type AuthErrorField = 'phone' | 'password' | 'otp' | null

function isCheckoutPath(path: string): boolean {
  return path === '/checkout' || path.startsWith('/checkout?')
}

function useAuthCopy(mode: AuthMode, nextPath: string) {
  return useMemo(() => {
    const toCheckout = isCheckoutPath(nextPath)
    return mode === 'login'
      ? {
          title: 'Welcome back',
          subtitle: toCheckout
            ? 'Sign in to finish your order.'
            : 'Sign in to track orders and check out faster.',
        }
      : {
          title: 'Create your account',
          subtitle: toCheckout
            ? 'One quick step, then back to your order.'
            : 'Faster checkout, and every order in one place.',
        }
  }, [mode, nextPath])
}

function checkoutNextPhone(nextPath: string): string {
  if (!isCheckoutPath(nextPath)) return ''
  return loadCheckoutCustomerDraft().phone
}

export function AuthExperience() {
  const { phoneOtpEnabled } = useStorefrontAuthConfig()
  const mode = useAuthMode()
  const router = useRouter()
  const searchParams = useSearchParams()
  const nextPath = searchParams.get('next') ?? '/account'
  const phoneQuery = isSignupPhoneQuery(searchParams.get('phone'))
  const googleErrorQuery = searchParams.get('google_error')
  const copy = useAuthCopy(mode, nextPath)
  const showMotion = useAuthShowMotion()

  const signIn = useAuthStore((state) => state.signIn)
  const signUp = useAuthStore((state) => state.signUp)
  const signOut = useAuthStore((state) => state.signOut)
  const user = useAuthStore((state) => state.user)
  const authHydrated = useAuthStore((state) => state._hydrated)
  const {
    setStep: setGoogleStep,
    registerGoogleHandler,
    googleError,
    setGoogleError,
  } = useAuthGoogleBridge()

  // Single source of truth — incomplete Google signup always shows the phone step.
  const showPhoneStep = Boolean(user?.needsPhone)
  const step: AuthStep = showPhoneStep ? 'google-phone' : 'form'

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [signupPassword, setSignupPassword] = useState('')
  const [error, setErrorMessage] = useState('')
  const [errorField, setErrorField] = useState<AuthErrorField>(null)
  const [loading, setLoading] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const [successCopy, setSuccessCopy] = useState('')
  const [googleName, setGoogleName] = useState(
    () => useAuthStore.getState().user?.name ?? '',
  )
  type PhoneTakenKind = 'recoverable' | 'contact-store' | null
  const [phoneTaken, setPhoneTaken] = useState<PhoneTakenKind>(null)
  const [otpCode, setOtpCode] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpDevHint, setOtpDevHint] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const phoneInputRef = useRef<HTMLInputElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)

  const setError = useCallback((message: string, field: AuthErrorField = null) => {
    setErrorMessage(message)
    setErrorField(field)
  }, [])

  // Which screen the card is showing. A change swaps the view and eases the height.
  const viewKey = redirecting ? 'success' : showPhoneStep ? 'google-phone' : mode
  useSmoothHeight(stageRef, viewKey, showMotion && !showPhoneStep)

  // Login ↔ signup share AuthExperience. Never wipe an in-progress phone step.
  useEffect(() => {
    if (useAuthStore.getState().user?.needsPhone) return
    setError('')
    setRedirecting(false)
    setSuccessCopy('')
    setGoogleStep('form')
    setOtpCode('')
    setOtpSent(false)
    setOtpDevHint('')
    setGoogleError('')
  }, [mode, setError, setGoogleStep, setGoogleError])

  // GIS redirect callback returns here with ?google_error=… when token exchange fails.
  useEffect(() => {
    if (!googleErrorQuery) return
    const message =
      googleErrorQuery === 'rate'
        ? 'Too many Google sign-in attempts. Wait a minute and try again.'
        : googleErrorQuery === 'csrf'
          ? 'Google sign-in expired. Tap Continue with Google again.'
          : 'Google sign-in did not complete. Please try again.'
    setError(message)
    setGoogleError(message)
  }, [googleErrorQuery, setError, setGoogleError])

  // Already signed in — skip login/signup UI (except incomplete Google phone step).
  useEffect(() => {
    if (!authHydrated || !user || user.needsPhone) return
    const destination = resolvePostAuthDestination(nextPath, mode)
    setSuccessCopy('Already signed in — taking you there…')
    setRedirecting(true)
    navigateAfterAuth(router, destination)
  }, [authHydrated, user, nextPath, mode, router])

  useEffect(() => {
    router.prefetch('/account')
    const nextPage = nextPath.split('?')[0] ?? '/account'
    if (nextPage.startsWith('/')) router.prefetch(nextPage)
    if (mode === 'login') router.prefetch('/forgot-password')
  }, [mode, router, nextPath])

  // Bridge + greeting stay in sync with needsPhone (hydrate / Google / One Tap).
  useEffect(() => {
    if (!user?.needsPhone) {
      setGoogleStep('form')
      return
    }
    setGoogleName(user.name || '')
    setGoogleStep('google-phone')
  }, [user?.needsPhone, user?.name, setGoogleStep])

  // Stale ?phone=1 after complete/cancel — drop query so UI isn't stuck.
  useEffect(() => {
    if (!phoneQuery || !authHydrated || user?.needsPhone) return
    if (mode !== 'signup') return
    const dest =
      nextPath && nextPath !== '/account'
        ? `/signup?next=${encodeURIComponent(nextPath)}`
        : '/signup'
    safeClientNavigate(router, dest, 'replace')
  }, [phoneQuery, authHydrated, user?.needsPhone, mode, nextPath, router])

  // Account already carries a phone (missing Customer row, not missing number) —
  // prefill so the user confirms instead of retyping it.
  useEffect(() => {
    if (!showPhoneStep) return
    const seed = user?.phone?.trim() || checkoutNextPhone(nextPath)
    if (!seed) return
    setPhone((current) => current || formatBdPhoneInput(seed))
  }, [showPhoneStep, user?.phone, nextPath])

  // Soft-focus after paint — autoFocus can white-flash mobile keyboards.
  useEffect(() => {
    if (!showPhoneStep) return
    const id = window.requestAnimationFrame(() => {
      phoneInputRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(id)
  }, [showPhoneStep])

  useEffect(() => {
    if (nextPath !== '/checkout' || mode !== 'signup' || showPhoneStep) return
    const draft = loadCheckoutCustomerDraft()
    if (draft.name) setName(draft.name)
    if (draft.email) setEmail(draft.email)
    if (draft.phone) setPhone(formatBdPhoneInput(draft.phone))
  }, [mode, nextPath, showPhoneStep])

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      const response = await authFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: identifier.trim(), password }),
      })
      const payload = (await response.json()) as {
        user?: { id: string; name: string; email: string; phone: string; needsPhone?: boolean }
        error?: string
      }

      if (!response.ok || !payload.user) {
        setError(payload.error ?? 'Unable to sign in.')
        return
      }

      invalidateAuthSessionReconcile()
      signIn(payload.user)

      if (payload.user.needsPhone) {
        setGoogleName(payload.user.name)
        setPhone('')
        setGoogleStep('google-phone')
        navigateAfterAuth(router, buildSignupPhonePath(nextPath))
        return
      }

      const destination = resolvePostAuthDestination(nextPath, 'login')
      setSuccessCopy('Signed in — taking you there…')
      setRedirecting(true)
      navigateAfterAuth(router, destination)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const finishAuth = useCallback(
    (authed: { id?: string; name: string; email: string; phone: string }, authMode: AuthMode) => {
      invalidateAuthSessionReconcile()
      setGoogleStep('form')
      if (authMode === 'signup') {
        signUp(authed)
        window.localStorage.setItem(
          'splaro-customer',
          JSON.stringify({
            name: authed.name,
            email: authed.email,
            phone: authed.phone,
          }),
        )
        setSuccessCopy(`Welcome, ${authed.name.split(' ')[0]}!`)
      } else {
        signIn(authed)
        setSuccessCopy('Signed in — taking you there…')
      }
      const destination = resolvePostAuthDestination(nextPath, authMode)
      setRedirecting(true)
      navigateAfterAuth(router, destination)
    },
    [nextPath, router, setGoogleStep, signIn, signUp],
  )

  const handleGoogle = useCallback(
    async (credential: string) => {
      setError('')
      setGoogleError('')
      try {
        const response = await authFetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ credential }),
        })
        const payload = (await response.json()) as {
          user?: { id: string; name: string; email: string; phone: string; needsPhone?: boolean }
          needsPhone?: boolean
          isNewUser?: boolean
          error?: string
        }

        if (!response.ok || !payload.user) {
          const message = payload.error ?? 'Google sign-in failed.'
          setError(message)
          setGoogleError(message)
          return
        }

        // Drop in-flight /api/auth/me that started before this cookie existed.
        invalidateAuthSessionReconcile()
        signIn(payload.user)

        if (payload.needsPhone || payload.user.needsPhone) {
          setGoogleName(payload.user.name)
          setPhone('')
          setOtpCode('')
          setOtpSent(false)
          setOtpDevHint('')
          setGoogleStep('google-phone')
          // Durable URL so remount / soft-nav still lands on phone step.
          const phonePath = buildSignupPhonePath(nextPath)
          if (typeof window !== 'undefined') {
            const here = `${window.location.pathname}${window.location.search}`
            if (here !== phonePath) {
              navigateAfterAuth(router, phonePath)
            }
          }
          return
        }

        // A returning shopper who happened to be on the Create-account tab is
        // still a login — only a freshly created account earns the welcome.
        finishAuth(payload.user, payload.isNewUser ? 'signup' : 'login')
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Network error. Please try again.'
        setError(message)
        setGoogleError(message)
      }
    },
    [finishAuth, nextPath, router, setError, setGoogleError, setGoogleStep, signIn],
  )

  useEffect(() => {
    registerGoogleHandler(handleGoogle)
    return () => registerGoogleHandler(null)
  }, [handleGoogle, registerGoogleHandler])

  const handleSendOtp = async () => {
    const phoneError = getBdPhoneError(phone)
    if (phoneError) {
      setError(phoneError, 'phone')
      return
    }
    setError('')
    setSendingOtp(true)
    try {
      const normalized = normalizeBdPhone(phone)
      const response = await authFetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone: normalized }),
      })
      const payload = (await response.json()) as { sent?: boolean; devCode?: string; error?: string }
      if (!response.ok || !payload.sent) {
        setError(payload.error ?? 'Could not send verification code.')
        setSendingOtp(false)
        return
      }
      setOtpSent(true)
      if (payload.devCode) setOtpDevHint(payload.devCode)
      setSendingOtp(false)
    } catch {
      setError('Network error. Please try again.')
      setSendingOtp(false)
    }
  }

  const handleCompleteGooglePhone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const phoneError = getBdPhoneError(phone)
    if (phoneError) {
      setError(phoneError, 'phone')
      return
    }
    if (phoneOtpEnabled && !otpCode.trim()) {
      setError('Enter the verification code sent to your phone.', 'otp')
      return
    }

    setError('')
    setLoading(true)
    try {
      const response = await authFetch('/api/auth/complete-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          phone: normalizeBdPhone(phone),
          ...(phoneOtpEnabled ? { code: otpCode.trim() } : {}),
        }),
      })
      const payload = (await response.json()) as {
        user?: { id: string; name: string; email: string; phone: string }
        error?: string
        code?: string
      }

      if (!response.ok || !payload.user) {
        setError(payload.error ?? 'Could not complete signup.')
        // The number belongs to another account — offer a way out instead of
        // leaving the shopper stuck on a step they cannot pass. Sign-in links
        // only help when that account can actually be opened.
        setPhoneTaken(
          payload.code === 'phone_taken'
            ? 'recoverable'
            : payload.code === 'phone_taken_no_recovery'
              ? 'contact-store'
              : null,
        )
        return
      }

      finishAuth(payload.user, 'signup')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleSignup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const phoneError = getBdPhoneError(phone)
    if (phoneError) {
      setError(phoneError, 'phone')
      return
    }
    if (signupPassword.length < 8 || !/[A-Za-z]/.test(signupPassword) || !/\d/.test(signupPassword)) {
      setError('Password must be at least 8 characters and include a letter and a number.', 'password')
      return
    }
    setLoading(true)

    try {
      const response = await authFetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: normalizeBdPhone(phone),
          password: signupPassword,
        }),
      })
      const payload = (await response.json()) as {
        user?: { id: string; name: string; email: string; phone: string }
        error?: string
      }

      if (!response.ok || !payload.user) {
        setError(payload.error ?? 'Unable to create account.')
        return
      }

      invalidateAuthSessionReconcile()
      signUp(payload.user)
      window.localStorage.setItem(
        'splaro-customer',
        JSON.stringify({
          name: payload.user.name,
          email: payload.user.email,
          phone: payload.user.phone,
        }),
      )
      setSuccessCopy(`Welcome, ${payload.user.name.split(' ')[0]}!`)
      setRedirecting(true)
      navigateAfterAuth(router, resolvePostAuthDestination(nextPath, 'signup'))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  /** Editing is the fix — stop showing the error as soon as the shopper starts. */
  const edit = (apply: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    apply(event.target.value)
    if (error) setError('')
  }

  // Google failures already sit beside the Google button; don't say them twice.
  const formError =
    error && error !== googleError ? (
      <p className="auth-form__error" role="alert">
        {error}
      </p>
    ) : null

  const loginFields = (
    <>
      <AuthField
        required
        type="text"
        name="username"
        label="Phone number or email"
        value={identifier}
        onChange={edit(setIdentifier)}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
      />
      <AuthField
        required
        type="password"
        name="password"
        label="Password"
        value={password}
        onChange={edit(setPassword)}
        autoComplete="current-password"
        enterKeyHint="go"
      />

      <div className="auth-form__row">
        <Link
          href="/forgot-password"
          className="auth-link auth-link--quiet"
          prefetch
          onClick={(event) => {
            event.preventDefault()
            safeClientNavigate(router, '/forgot-password')
          }}
        >
          Forgot password?
        </Link>
      </div>

      {formError}

      <AuthSubmitButton loading={loading} loadingLabel="Signing in…">
        Sign in
      </AuthSubmitButton>
    </>
  )

  const signupFields = (
    <>
      <AuthField
        required
        confirmValid
        type="text"
        name="name"
        label="Full name"
        value={name}
        onChange={edit(setName)}
        autoComplete="name"
        enterKeyHint="next"
      />
      <AuthField
        required
        confirmValid
        type="email"
        name="email"
        label="Email address"
        value={email}
        onChange={edit(setEmail)}
        autoComplete="email"
        autoCapitalize="none"
        enterKeyHint="next"
      />
      <AuthField
        required
        confirmValid
        type="tel"
        name="phone"
        inputMode="numeric"
        label="Mobile number"
        placeholder="01XXXXXXXXX"
        value={phone}
        onChange={edit((value) => setPhone(formatBdPhoneInput(value)))}
        invalid={errorField === 'phone'}
        autoComplete="tel-national"
        enterKeyHint="next"
      />
      <AuthField
        required
        confirmValid
        type="password"
        name="new-password"
        label="Password"
        hint="8 or more characters, with a letter and a number."
        value={signupPassword}
        onChange={edit(setSignupPassword)}
        invalid={errorField === 'password'}
        autoComplete="new-password"
        minLength={8}
        enterKeyHint="go"
      />

      {formError}

      <AuthSubmitButton loading={loading} loadingLabel="Creating account…">
        Create account
      </AuthSubmitButton>
    </>
  )

  const leavePhoneStep = async (destination: string) => {
    setError('')
    await signOut()
    setPhone('')
    setOtpCode('')
    setOtpSent(false)
    setOtpDevHint('')
    setGoogleName('')
    setPhoneTaken(null)
    setGoogleStep('form')
    setGoogleError('')
    invalidateAuthSessionReconcile()
    safeClientNavigate(router, destination, 'replace')
  }

  const handleCancelGooglePhone = () => leavePhoneStep('/signup')

  /** The number is on another account — drop this half-made session and sign in there. */
  const handleSignInInstead = () =>
    leavePhoneStep(
      nextPath && nextPath !== '/account'
        ? `/login?next=${encodeURIComponent(nextPath)}`
        : '/login',
    )

  const googlePhoneFields = (
    <>
      <AuthField
        required
        confirmValid
        type="tel"
        name="phone"
        inputMode="numeric"
        inputRef={phoneInputRef}
        label="Mobile number"
        placeholder="01XXXXXXXXX"
        value={phone}
        onChange={edit((value) => {
          setPhone(formatBdPhoneInput(value))
          // Typing a different number clears the "belongs to another account" branch.
          if (phoneTaken) setPhoneTaken(null)
        })}
        invalid={errorField === 'phone' || phoneTaken !== null}
        autoComplete="tel-national"
      />
      {phoneOtpEnabled ? (
        <>
          <button
            type="button"
            className="auth-link auth-link--quiet auth-otp-send"
            onClick={() => void handleSendOtp()}
            disabled={sendingOtp || loading}
          >
            {sendingOtp ? 'Sending code…' : otpSent ? 'Resend verification code' : 'Send verification code'}
          </button>
          {otpDevHint ? <p className="auth-form__dev-hint">Dev code: {otpDevHint}</p> : null}
          <AuthField
            required
            type="text"
            name="otp"
            inputMode="numeric"
            label="6-digit code"
            value={otpCode}
            onChange={edit((value) => setOtpCode(value.replace(/\D/g, '').slice(0, 6)))}
            invalid={errorField === 'otp'}
            autoComplete="one-time-code"
            className="auth-field__input--code"
          />
        </>
      ) : null}
      {formError}
      {phoneTaken === 'recoverable' ? (
        <div className="auth-form__recovery">
          <p className="auth-form__hint">
            Already ordered with this number? Sign in to that account instead.
          </p>
          <div className="auth-form__recovery-actions">
            <Link
              href={`/login?next=${encodeURIComponent(nextPath)}`}
              className="auth-link"
              onClick={(event) => {
                event.preventDefault()
                void handleSignInInstead()
              }}
            >
              Sign in to that account
            </Link>
            <Link
              href={`/forgot-password?identifier=${encodeURIComponent(normalizeBdPhone(phone))}`}
              className="auth-link auth-link--quiet"
            >
              Forgot password?
            </Link>
          </div>
        </div>
      ) : phoneTaken === 'contact-store' ? (
        <div className="auth-form__recovery">
          <p className="auth-form__hint">
            We already have this number on a record from an earlier order. Message us and
            we&apos;ll link it to this account — or finish with a different number for now.
          </p>
          <div className="auth-form__recovery-actions">
            <Link href="/contact" className="auth-link">
              Contact us
            </Link>
          </div>
        </div>
      ) : null}
      <AuthSubmitButton loading={loading} loadingLabel="Continuing…">
        Continue
      </AuthSubmitButton>
      <button
        type="button"
        className="auth-link auth-link--quiet auth-google-phone-cancel"
        onClick={() => void handleCancelGooglePhone()}
        disabled={loading}
      >
        Use a different account
      </button>
    </>
  )

  const greetingName = googleName.split(' ')[0] || user?.name?.split(' ')[0] || 'there'
  const heading = showPhoneStep
    ? {
        title: 'One last detail',
        subtitle: `Hi ${greetingName} — add your mobile for delivery, then you’re in.`,
      }
    : copy

  const form = showPhoneStep
    ? { fields: googlePhoneFields, onSubmit: handleCompleteGooglePhone }
    : mode === 'login'
      ? { fields: loginFields, onSubmit: handleLogin }
      : { fields: signupFields, onSubmit: handleSignup }

  return (
    <div className="auth-card" data-auth-step={step}>
      {showPhoneStep || redirecting ? null : <AuthModeSwitch nextPath={nextPath} />}

      <div ref={stageRef} className="auth-card__stage">
        {/*
          Keyed so each view plays its own CSS entrance. Deliberately not
          AnimatePresence: its exit wait stalled the tab switch, and once left a
          blank card behind when Google tore its iframe down mid-exit.
        */}
        <div key={viewKey} className="auth-card__view">
          {redirecting ? (
            <div className="auth-success" role="status">
              <span className="auth-success__icon" aria-hidden="true">
                <Check className="h-5 w-5" strokeWidth={2.4} />
              </span>
              <p className="auth-success__title">{successCopy}</p>
              <p className="auth-success__hint">One moment…</p>
            </div>
          ) : (
            <>
              <div className="auth-card__heading">
                <h1 className="auth-card__title">{heading.title}</h1>
                <p className="auth-card__subtitle">{heading.subtitle}</p>
              </div>
              <form onSubmit={form.onSubmit} className="auth-form">
                {form.fields}
              </form>
            </>
          )}
        </div>

        {/* Outside the keyed view: Google's button survives the Sign in ↔ Create account switch. */}
        {showPhoneStep || redirecting ? null : <AuthGoogleGlassFooter placement="in-card" />}

        {viewKey === 'signup' ? (
          <p className="auth-card__legal">
            By creating an account, you agree to our{' '}
            <Link href="/terms" className="auth-link auth-link--legal">
              Terms
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="auth-link auth-link--legal">
              Privacy Policy
            </Link>
            .
          </p>
        ) : null}
      </div>
    </div>
  )
}
