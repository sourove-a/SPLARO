'use client'

import { create } from 'zustand'

export type UploadPhase = 'compressing' | 'uploading' | 'processing' | 'done' | 'error'

export interface UploadTask {
  id: string
  name: string
  phase: UploadPhase
  /** 0–100 for the transfer itself; the other phases carry no percentage. */
  percent: number
  /** Bytes saved by client-side compression, when it helped. */
  savedBytes: number
  error?: string
  endedAt?: number
}

interface UploadProgressStore {
  tasks: UploadTask[]
  start: (id: string, name: string) => void
  patch: (id: string, patch: Partial<Omit<UploadTask, 'id'>>) => void
  clearFinished: () => void
}

/**
 * Every admin upload, in one place.
 *
 * Only the media library had an upload UI; a product photo, a brand logo or an
 * expense receipt uploaded through a frozen-looking button. `uploadAdminImage`
 * now reports here for all of them, so a single indicator in the shell can show
 * what is happening without six screens each growing their own.
 */
export const useUploadProgressStore = create<UploadProgressStore>()((set) => ({
  tasks: [],
  start: (id, name) =>
    set((s) => ({
      tasks: [
        ...s.tasks.filter((t) => t.id !== id),
        { id, name, phase: 'compressing', percent: 0, savedBytes: 0 },
      ],
    })),
  patch: (id, patch) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    })),
  // Finished rows linger briefly so the result is readable, then go.
  clearFinished: () =>
    set((s) => ({
      tasks: s.tasks.filter(
        (t) => t.phase !== 'done' && t.phase !== 'error',
      ),
    })),
}))

/** Imperative handle — `uploadAdminImage` is a lib and holds no React context. */
export const uploadProgress = {
  start: (id: string, name: string) => useUploadProgressStore.getState().start(id, name),
  patch: (id: string, patch: Partial<Omit<UploadTask, 'id'>>) =>
    useUploadProgressStore.getState().patch(id, patch),
}
