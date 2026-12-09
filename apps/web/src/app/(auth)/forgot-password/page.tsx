import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthCardSkeleton } from '@/components/auth/AuthSkeleton'
import ForgotPasswordPageClient from './page-client'

export const metadata: Metadata = {
  title: 'Forgot password',
  description: 'Reset your SPLARO account password.',
}

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthCardSkeleton label="Loading reset form" />
      }
    >
      <ForgotPasswordPageClient />
    </Suspense>
  )
}
