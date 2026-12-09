'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { DcModal } from './DcModal'

export interface DcConfirmRequest {
  /** The question itself — "Archive this product?" */
  title: string
  /** What confirming actually does, including anything irreversible. */
  subtitle?: string
  confirmLabel?: string
  /** Destructive confirms get the red button. */
  danger?: boolean
}

/**
 * `window.confirm` replacement built on {@link DcModal}.
 *
 * A call site keeps its shape — `if (!(await confirm({...}))) return` — so the
 * action stays in one function instead of being split across a state machine,
 * and the admin stops rendering an OS dialog that ignores the design, the theme
 * and the focus ring.
 *
 * Render `confirmDialog` once anywhere in the component; it portals to <body>.
 */
export function useDcConfirm(): {
  confirm: (request: DcConfirmRequest) => Promise<boolean>
  confirmDialog: ReactNode
} {
  const [request, setRequest] = useState<DcConfirmRequest | null>(null)
  const resolveRef = useRef<((ok: boolean) => void) | null>(null)

  // An unmount mid-question must not leave the caller awaiting forever.
  useEffect(
    () => () => {
      resolveRef.current?.(false)
      resolveRef.current = null
    },
    [],
  )

  const confirm = useCallback((next: DcConfirmRequest) => {
    // A second question while one is open answers the first with "no".
    resolveRef.current?.(false)
    setRequest(next)
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve
    })
  }, [])

  const settle = useCallback((ok: boolean) => {
    setRequest(null)
    const resolve = resolveRef.current
    resolveRef.current = null
    resolve?.(ok)
  }, [])

  const confirmDialog = (
    <DcModal
      open={request !== null}
      title={request?.title ?? ''}
      subtitle={request?.subtitle}
      confirmLabel={request?.confirmLabel ?? 'Confirm'}
      danger={request?.danger}
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  )

  return { confirm, confirmDialog }
}
