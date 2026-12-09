import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthCardSkeleton } from '@/components/auth/AuthSkeleton'
import VerifyEmailPageClient from './page-client'

export const metadata: Metadata = {
  title: 'Verify email',
  description: 'Confirm your SPLARO account email.',
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <AuthCardSkeleton label="Verifying email" />
      }
    >
      <VerifyEmailPageClient />
    </Suspense>
  )
}
