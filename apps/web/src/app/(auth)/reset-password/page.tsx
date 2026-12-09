import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthCardSkeleton } from '@/components/auth/AuthSkeleton'
import ResetPasswordPageClient from './page-client'

export const metadata: Metadata = {
  title: 'Reset password',
  description: 'Create a new password for your SPLARO account.',
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthCardSkeleton label="Loading reset form" />
      }
    >
      <ResetPasswordPageClient />
    </Suspense>
  )
}
