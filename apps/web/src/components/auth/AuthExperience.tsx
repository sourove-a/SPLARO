'use client'

import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Check } from 'lucide-react'
import { AuthField } from '@/components/auth/AuthField'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
import { authFetch } from '@/lib/auth/auth-fetch'
import { invalidateAuthSessionReconcile } from '@/lib/api/session'
import { navigateAfterAuth, safeClientNavigate } from '@/lib/navigation/safe-client-navigate'
import { resolvePostAuthDestination } from '@/lib/auth/post-auth-destination'
import {
  buildSignupPhonePath,
  isSignupPhoneQuery,
} from '@/lib/auth/signup-phone-path'
import { loadCheckoutCustomerDraft } from '@/lib/checkout/customer-draft'
import {
  formatBdPhoneInput,
  getBdPhoneError,
  normalizeBdPhone,
} from '@/lib/checkout/phone'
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

/**
 * One question per screen. Sign in and create account share the opening one —
 * the email or number decides what comes next:
 *
 *   identifier ─┬─ password        account with a password
 *               ├─ google-account  account that signs in with Google
 *               ├─ email-link      known from an order, no password: email a link
 *               ├─ phone-only      known from an order by number alone
 *               └─ name ─(email, if they started with a number)─ new-password
 *
 * Signing up by email leaves the number for last: the account exists first, then
 * the phone step (user.needsPhone) asks for it.
 */
type FlowStep =
  | 'identifier'
  | 'password'
  | 'google-account'
  | 'email-link'
  | 'phone-only'
  | 'name'
  | 'email'
  | 'new-password'

/** What /api/auth/lookup says about an email or number. */
type AccountKind = 'new' | 'password' | 'google' | 'no-password' | 'phone-only'

const STEP_FOR_ACCOUNT: Record<AccountKind, FlowStep> = {
  new: 'name',
  password: 'password',
  google: 'google-account',
  'no-password': 'email-link',
  'phone-only': 'phone-only',
}

/** The screen Back returns to. */
function previousStep(step: FlowStep, byEmail: boolean): FlowStep | null {
  if (step === 'identifier') return null
  if (step === 'email') return 'name'
  if (step === 'new-password') return byEmail ? 'name' : 'email'
  return 'identifier'
}

/** Screens from the opening question to `step`, in order — one history entry each. */
function stepPath(step: FlowStep, byEmail: boolean): FlowStep[] {
  const path: FlowStep[] = [step]
  for (let prev = previousStep(step, byEmail); prev; prev = previousStep(prev, byEmail)) {
    path.unshift(prev)
  }
  return path
}

function isFlowStep(value: unknown): value is FlowStep {
  return (
    typeof value === 'string' &&
    ['identifier', 'password', 'google-account', 'email-link', 'phone-only', 'name', 'email', 'new-password'].includes(value)
  )
}

/** Field an error belongs to — null when it is about the attempt as a whole. */
type AuthErrorField = 'identifier' | 'name' | 'email' | 'phone' | 'password' | 'otp' | null

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Loose on purpose: the server decides who exists, this only catches typos and blanks. */
function looksLikeIdentifier(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.includes('@') ? EMAIL_RE.test(trimmed) : trimmed.replace(/\D/g, '').length >= 10
}

/** Signup errors come back as prose; put each one on the screen that can fix it. */
function signupErrorField(message: string): AuthErrorField {
  if (/password/i.test(message)) return 'password'
  if (/e-?mail/i.test(message)) return 'email'
  if (/phone|mobile/i.test(message)) return 'phone'
  return null
}

function checkoutNextPhone(nextPath: string): string {
  if (nextPath !== '/checkout' && !nextPath.startsWith('/checkout?')) return ''
  return loadCheckoutCustomerDraft().phone
}

export function AuthExperience() {
  const { phoneOtpEnabled } = useStorefrontAuthConfig()
  const mode = useAuthMode()
  const router = useRouter()
  const searchParams = useSearchParams()
  const nextPath = searchParams.get('next') ?? '/account'
  const nextQuery = `?next=${encodeURIComponent(nextPath)}`
  const phoneQuery = isSignupPhoneQuery(searchParams.get('phone'))
  const googleErrorQuery = searchParams.get('google_error')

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
  const stepInputRef = useRef<HTMLInputElement | null>(null)
  const skipNextPop = useRef(false)
  const [flowStep, setFlowStep] = useState<FlowStep>('identifier')
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const [linkSent, setLinkSent] = useState(false)
  /** Started with an email (the number comes last) rather than a phone number. */
  const byEmail = identifier.trim().includes('@')

  const setError = useCallback((message: string, field: AuthErrorField = null) => {
    setErrorMessage(message)
    setErrorField(field)
  }, [])

  /**
   * Swap the screen and focus its first field in the same tick. iOS only keeps
   * the keyboard up when focus moves inside the tap that asked for it.
   */
  const goToStep = (target: FlowStep, towards: 'forward' | 'back') => {
    const from = flowStep
    flushSync(() => {
      setDirection(towards)
      setError('')
      setFlowStep(target)
    })
    stepInputRef.current?.focus({ preventScroll: true })
    // Each question is a history entry, so a phone's back gesture returns to
    // the previous question instead of throwing the shopper out of sign in.
    if (towards === 'forward') window.history.pushState({ authStep: target }, '')
    else if (window.history.state?.authStep) {
      const path = stepPath(from, byEmail)
      const steps = path.indexOf(from) - Math.max(0, path.indexOf(target))
      skipNextPop.current = true
      window.history.go(-Math.max(1, steps))
    }
  }

  const goBack = () => goToStep(previousStep(flowStep, byEmail) ?? 'identifier', 'back')

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      // Our own history.go(): the screen already moved, only the URL stack lagged.
      if (skipNextPop.current) {
        skipNextPop.current = false
        return
      }
      const target: unknown = event.state?.authStep
      setError('')
      // Back only: forward re-entry is never replayed, it would skip that
      // question's checks (and the account lookup that chose it).
      setDirection('back')
      setFlowStep((current) =>
        isFlowStep(target) && target !== current && stepPath(current, true).concat(stepPath(current, false)).includes(target)
          ? target
          : 'identifier',
      )
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [setError])

  // Login ↔ signup share AuthExperience. Never wipe an in-progress phone step.
  useEffect(() => {
    if (useAuthStore.getState().user?.needsPhone) return
    setError('')
    setDirection('forward')
    setFlowStep('identifier')
    setLinkSent(false)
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
          : googleErrorQuery === 'cancelled'
            ? 'Google sign-in was cancelled.'
            : googleErrorQuery === 'config'
              ? 'Google sign-in is not available right now. Use your email or phone instead.'
              : 'Google sign-in did not complete. Please try again.'
    setError(message)
    setGoogleError(message)
  }, [googleErrorQuery, setError, setGoogleError])

  // Already signed in — skip login/signup UI (except incomplete Google phone step).
  // Not when this page just signed them in: that navigation and its welcome are
  // already under way, and repeating them here would overwrite both.
  useEffect(() => {
    if (!authHydrated || !user || user.needsPhone || redirecting) return
    const destination = resolvePostAuthDestination(nextPath, mode)
    setSuccessCopy('Already signed in — taking you there…')
    setRedirecting(true)
    navigateAfterAuth(router, destination)
  }, [authHydrated, user, nextPath, mode, router, redirecting])

  useEffect(() => {
    router.prefetch('/account')
    const nextPage = nextPath.split('?')[0] ?? '/account'
    if (nextPage.startsWith('/')) router.prefetch(nextPage)
    router.prefetch('/forgot-password')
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

  // Stale ?phone=1 after cancel — drop query so UI isn't stuck. After a completed
  // phone step the shopper is signed in and already on the way out; replacing the
  // URL here cancelled that navigation and left them on /signup.
  useEffect(() => {
    if (!phoneQuery || !authHydrated || user) return
    if (mode !== 'signup') return
    const dest =
      nextPath && nextPath !== '/account'
        ? `/signup?next=${encodeURIComponent(nextPath)}`
        : '/signup'
    safeClientNavigate(router, dest, 'replace')
  }, [phoneQuery, authHydrated, user, mode, nextPath, router])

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
    setIdentifier((current) => current || draft.email || (draft.phone ? formatBdPhoneInput(draft.phone) : ''))
  }, [mode, nextPath, showPhoneStep])

  /** Ask the server whether this email or number has an account, then open the matching screen. */
  const handleIdentifier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!looksLikeIdentifier(identifier)) {
      setError('Enter a phone number or email.', 'identifier')
      return
    }
    setError('')
    setLoading(true)
    try {
      const response = await authFetch('/api/auth/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier: identifier.trim() }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        account?: AccountKind
        error?: string
      }
      const target = payload.account ? STEP_FOR_ACCOUNT[payload.account] : undefined
      if (!response.ok || !target) {
        setError(payload.error ?? 'Could not check that account. Please try again.', 'identifier')
        return
      }
      setLinkSent(false)
      goToStep(target, 'forward')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Please try again.', 'identifier')
    } finally {
      setLoading(false)
    }
  }

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!password) {
      setError('Enter your password.', 'password')
      return
    }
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
        setError(payload.error ?? 'Unable to sign in.', 'password')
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

  const handleSignupName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (name.trim().length < 2) {
      setError('Enter your full name.', 'name')
      return
    }
    // Started with a number: the account still needs an email to sign in with.
    goToStep(byEmail ? 'new-password' : 'email', 'forward')
  }

  const handleSignupEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.', 'email')
      return
    }
    goToStep('new-password', 'forward')
  }

  const handleSignup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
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
          email: (byEmail ? identifier : email).trim().toLowerCase(),
          // By email, the number is asked for on the next screen instead.
          ...(byEmail ? {} : { phone: normalizeBdPhone(identifier) }),
          password: signupPassword,
        }),
      })
      const payload = (await response.json()) as {
        user?: { id: string; name: string; email: string; phone: string; needsPhone?: boolean }
        error?: string
      }

      if (!response.ok || !payload.user) {
        const message = payload.error ?? 'Unable to create account.'
        const field = signupErrorField(message)
        // Send the shopper back to the screen that can fix it.
        if (field === 'phone' || (field === 'email' && byEmail)) {
          goToStep('identifier', 'back')
          setError(message, 'identifier')
          return
        }
        if (field === 'email') {
          goToStep('email', 'back')
          setError(message, 'email')
          return
        }
        setError(message, field)
        return
      }

      invalidateAuthSessionReconcile()
      signUp(payload.user)

      // Account made; the number is the last question. needsPhone puts the phone
      // step on screen, and the URL keeps it there across a reload.
      if (payload.user.needsPhone) {
        setGoogleName(payload.user.name)
        setPhone('')
        setGoogleStep('google-phone')
        navigateAfterAuth(router, buildSignupPhonePath(nextPath))
        return
      }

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

  /** Known from an order but never given a password: email a link to set one. */
  const handleSendSetPasswordLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (linkSent) return
    setError('')
    setLoading(true)
    try {
      const response = await authFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: identifier.trim() }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean
        error?: string
      }
      if (!response.ok || !payload.success) {
        setError(payload.error ?? 'Could not send the link. Please try again.')
        return
      }
      setLinkSent(true)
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

  const fieldError = (field: AuthErrorField) =>
    error && errorField === field ? { error } : {}

  // Google failures already sit beside the Google button; don't say them twice.
  const formError =
    error && errorField === null && error !== googleError ? (
      <p className="auth-form__error" role="alert">
        {error}
      </p>
    ) : null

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

  const backButton = (onBack: () => void) => (
    <button
      type="button"
      className="auth-step__back"
      onClick={onBack}
      disabled={loading}
      aria-label="Back"
    >
      <ArrowLeft className="h-5 w-5" strokeWidth={2} aria-hidden />
    </button>
  )

  const identifierStep = {
    title: mode === 'signup' ? 'Create your account' : 'What’s your phone number or email?',
    ...(mode === 'signup' ? { subtitle: 'Start with your email or phone number.' } : {}),
    onSubmit: handleIdentifier,
    body: (
      <>
        <AuthField
          hideLabel
          type="text"
          name="username"
          label="Phone number or email"
          placeholder="Enter phone number or email"
          inputRef={stepInputRef}
          value={identifier}
          onChange={edit(setIdentifier)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          {...fieldError('identifier')}
        />
        {formError}
        <AuthSubmitButton loading={loading} loadingLabel="Checking…">
          Continue
        </AuthSubmitButton>
      </>
    ),
  }

  /** Password managers pair a login by finding the username beside the password. */
  const hiddenUsername = (value: string) => (
    <input
      type="text"
      name="username"
      autoComplete="username"
      value={value}
      readOnly
      tabIndex={-1}
      aria-hidden
      className="sr-only"
    />
  )

  const forgotPasswordHref = `/forgot-password?identifier=${encodeURIComponent(identifier.trim())}`

  const passwordStep = {
    title: 'Welcome back',
    subtitle: identifier.trim(),
    onSubmit: handleLogin,
    body: (
      <>
        {hiddenUsername(identifier)}
        <AuthField
          hideLabel
          type="password"
          name="password"
          label="Password"
          placeholder="Enter your password"
          inputRef={stepInputRef}
          value={password}
          onChange={edit(setPassword)}
          autoComplete="current-password"
          enterKeyHint="go"
          {...fieldError('password')}
        />
        {formError}
        <div className="auth-chips">
          <Link
            href={forgotPasswordHref}
            className="auth-chip"
            prefetch
            onClick={(event) => {
              event.preventDefault()
              safeClientNavigate(router, forgotPasswordHref)
            }}
          >
            I forgot my password
          </Link>
        </div>
        <div className="auth-step__nav">
          {backButton(goBack)}
          <AuthSubmitButton compact loading={loading} loadingLabel="Signing in…">
            Sign in
          </AuthSubmitButton>
        </div>
      </>
    ),
  }

  const googleAccountStep = {
    title: 'Continue with Google',
    subtitle: `${identifier.trim()} signs in with Google.`,
    // Nothing to submit here — Google's own screen is the next step.
    onSubmit: (event: FormEvent<HTMLFormElement>) => event.preventDefault(),
    body: (
      <>
        <AuthGoogleGlassFooter placement="in-card" hint={identifier.trim()} divider={false} />
        {formError}
        <div className="auth-chips">
          <Link href={forgotPasswordHref} className="auth-chip">
            Set a password instead
          </Link>
        </div>
        <div className="auth-step__nav">{backButton(goBack)}</div>
      </>
    ),
  }

  const emailLinkStep = {
    title: linkSent ? 'Check your email' : 'Set a password',
    subtitle: linkSent
      ? 'We sent a link to set your password. Open it on this phone or computer, then sign in.'
      : byEmail
        ? `${identifier.trim()} is on an earlier order but has no password yet. We’ll email you a link to set one.`
        : 'This number is on an earlier order but has no password yet. We’ll email a link to the address on that order.',
    onSubmit: handleSendSetPasswordLink,
    body: (
      <>
        {formError}
        {linkSent ? null : (
          <AuthSubmitButton loading={loading} loadingLabel="Sending…">
            Email me a link
          </AuthSubmitButton>
        )}
        <div className="auth-step__nav">{backButton(goBack)}</div>
      </>
    ),
  }

  const phoneOnlyStep = {
    title: 'We know this number',
    subtitle:
      'It’s on an earlier order, but there’s no email on it to send a sign-in link to. Message us and we’ll set up your account — or continue with your email.',
    onSubmit: (event: FormEvent<HTMLFormElement>) => event.preventDefault(),
    body: (
      <>
        <div className="auth-chips">
          <Link href="/contact" className="auth-chip">
            Contact us
          </Link>
        </div>
        <div className="auth-step__nav">{backButton(goBack)}</div>
      </>
    ),
  }

  const nameStep = {
    title: 'What’s your name?',
    subtitle: `New here — let’s make an account for ${identifier.trim()}.`,
    onSubmit: handleSignupName,
    body: (
      <>
        <AuthField
          hideLabel
          type="text"
          name="name"
          label="Full name"
          placeholder="Full name"
          inputRef={stepInputRef}
          value={name}
          onChange={edit(setName)}
          autoComplete="name"
          enterKeyHint="next"
          {...fieldError('name')}
        />
        {formError}
        <div className="auth-step__nav">
          {backButton(goBack)}
          <AuthSubmitButton compact loading={loading} loadingLabel="Continuing…">
            Next
          </AuthSubmitButton>
        </div>
      </>
    ),
  }

  const emailStep = {
    title: 'What’s your email?',
    subtitle: 'For order receipts, and to sign in with.',
    onSubmit: handleSignupEmail,
    body: (
      <>
        <AuthField
          hideLabel
          type="email"
          name="email"
          label="Email"
          placeholder="name@example.com"
          inputRef={stepInputRef}
          value={email}
          onChange={edit(setEmail)}
          autoComplete="email"
          autoCapitalize="none"
          enterKeyHint="next"
          {...fieldError('email')}
        />
        {formError}
        <div className="auth-step__nav">
          {backButton(goBack)}
          <AuthSubmitButton compact loading={loading} loadingLabel="Continuing…">
            Next
          </AuthSubmitButton>
        </div>
      </>
    ),
  }

  const newPasswordStep = {
    title: 'Create a password',
    subtitle: byEmail ? identifier.trim() : email.trim(),
    onSubmit: handleSignup,
    body: (
      <>
        {hiddenUsername(byEmail ? identifier : email)}
        <AuthField
          hideLabel
          type="password"
          name="new-password"
          label="Password"
          placeholder="Password"
          hint="8 or more characters, with a letter and a number."
          inputRef={stepInputRef}
          value={signupPassword}
          onChange={edit(setSignupPassword)}
          autoComplete="new-password"
          enterKeyHint="go"
          {...fieldError('password')}
        />
        {formError}
        <p className="auth-card__legal">
          By creating an account, you agree to our{' '}
          <Link href="/terms" className="auth-link">
            Terms
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="auth-link">
            Privacy Policy
          </Link>
          .
        </p>
        <div className="auth-step__nav">
          {backButton(goBack)}
          <AuthSubmitButton compact loading={loading} loadingLabel="Creating…">
            Create account
          </AuthSubmitButton>
        </div>
      </>
    ),
  }

  const greetingName = googleName.split(' ')[0] || user?.name?.split(' ')[0] || ''

  const googlePhoneStep = {
    title: 'What’s your mobile number?',
    subtitle: `${greetingName ? `Hi ${greetingName} — we` : 'We'} need it for delivery, then you’re in.`,
    onSubmit: handleCompleteGooglePhone,
    body: (
      <>
        <AuthField
          hideLabel
          type="tel"
          name="phone"
          inputMode="numeric"
          inputRef={phoneInputRef}
          label="Mobile number"
          lead="+88"
          placeholder="01XXXXXXXXX"
          value={phone}
          onChange={edit((value) => {
            setPhone(formatBdPhoneInput(value))
            // Typing a different number clears the "belongs to another account" branch.
            if (phoneTaken) setPhoneTaken(null)
          })}
          autoComplete="tel-national"
          {...fieldError('phone')}
        />
        {phoneOtpEnabled ? (
          <>
            <div className="auth-chips">
              <button
                type="button"
                className="auth-chip"
                onClick={() => void handleSendOtp()}
                disabled={sendingOtp || loading}
              >
                {sendingOtp ? 'Sending code…' : otpSent ? 'Resend code' : 'Send verification code'}
              </button>
            </div>
            {otpDevHint ? <p className="auth-form__hint">Dev code: {otpDevHint}</p> : null}
            <AuthField
              type="text"
              name="otp"
              inputMode="numeric"
              label="6-digit code"
              value={otpCode}
              onChange={edit((value) => setOtpCode(value.replace(/\D/g, '').slice(0, 6)))}
              autoComplete="one-time-code"
              className="auth-field__input--code"
              {...fieldError('otp')}
            />
          </>
        ) : null}
        {formError}
        {phoneTaken === 'recoverable' ? (
          <div className="auth-form__recovery">
            <p className="auth-form__hint">
              Already ordered with this number? Sign in to that account instead.
            </p>
            <div className="auth-chips">
              <Link
                href={`/login?next=${encodeURIComponent(nextPath)}`}
                className="auth-chip"
                onClick={(event) => {
                  event.preventDefault()
                  void handleSignInInstead()
                }}
              >
                Sign in to that account
              </Link>
              <Link
                href={`/forgot-password?identifier=${encodeURIComponent(normalizeBdPhone(phone))}`}
                className="auth-chip"
              >
                I forgot my password
              </Link>
            </div>
          </div>
        ) : phoneTaken === 'contact-store' ? (
          <div className="auth-form__recovery">
            <p className="auth-form__hint">
              We already have this number on a record from an earlier order. Message us and
              we&apos;ll link it to this account — or finish with a different number for now.
            </p>
            <div className="auth-chips">
              <Link href="/contact" className="auth-chip">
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
          className="auth-secondary"
          onClick={() => void handleCancelGooglePhone()}
          disabled={loading}
        >
          Use a different account
        </button>
      </>
    ),
  }

  // Which question is on screen.
  const viewKey: FlowStep | 'google-phone' = showPhoneStep ? 'google-phone' : flowStep
  const view: {
    title: string
    subtitle?: string
    onSubmit: (event: FormEvent<HTMLFormElement>) => void
    body: ReactNode
  } = {
    identifier: identifierStep,
    password: passwordStep,
    'google-account': googleAccountStep,
    'email-link': emailLinkStep,
    'phone-only': phoneOnlyStep,
    name: nameStep,
    email: emailStep,
    'new-password': newPasswordStep,
    'google-phone': googlePhoneStep,
  }[viewKey]

  if (redirecting) {
    return (
      <div className="auth-card">
        <div className="auth-success" role="status">
          <span className="auth-success__icon" aria-hidden="true">
            <Check className="h-6 w-6" strokeWidth={2.4} />
          </span>
          <p className="auth-card__title">{successCopy}</p>
          <p className="auth-card__subtitle">One moment…</p>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-card" data-auth-step={step}>
      {/*
        Keyed so each screen plays its own CSS entrance. Deliberately not
        AnimatePresence: its exit wait stalled the switch, and once left a blank
        card behind when Google tore its iframe down mid-exit.
      */}
      <div key={viewKey} className="auth-step" data-direction={direction}>
        <h1 className="auth-card__title">{view.title}</h1>
        {view.subtitle ? <p className="auth-card__subtitle">{view.subtitle}</p> : null}
        <form onSubmit={view.onSubmit} className="auth-form" noValidate>
          {view.body}
        </form>
      </div>

      {/* Google and the sign in / create account crossover belong to the opening question only. */}
      {viewKey === 'identifier' ? (
        <div className="auth-entry">
          <AuthGoogleGlassFooter placement="in-card" />
          <Link
            href={mode === 'login' ? `/signup${nextQuery}` : `/login${nextQuery}`}
            replace
            scroll={false}
            className="auth-secondary"
          >
            {mode === 'login' ? 'Create account' : 'Sign in instead'}
          </Link>
        </div>
      ) : null}
    </div>
  )
}
