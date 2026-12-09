import '@/styles/pages/auth.css'
import { AuthShellSkeleton } from '@/components/auth/AuthSkeleton'

/** Instant login-panel chrome while the auth client chunk hydrates. */
export default function AuthLoading() {
  return <AuthShellSkeleton />
}
