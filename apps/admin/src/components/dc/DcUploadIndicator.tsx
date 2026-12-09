'use client'

import { useEffect } from 'react'

import { DcIcon } from '@/components/dc/DcIcon'
import { useUploadProgressStore, type UploadTask } from '@/store/uploadProgressStore'

/** How long a finished row stays readable before the indicator drops it. */
const LINGER_MS = 2600

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
  return `${Math.round(bytes / 1024)}KB`
}

function phaseLabel(task: UploadTask): string {
  if (task.phase === 'error') return task.error ?? 'Upload failed'
  if (task.phase === 'done') {
    return task.savedBytes > 0 ? `Done · ${formatBytes(task.savedBytes)} saved` : 'Done'
  }
  if (task.phase === 'compressing') return 'Shrinking…'
  if (task.phase === 'processing') return 'Optimizing…'
  return `${task.percent}%`
}

/**
 * One place that says what is uploading, for every screen in the admin.
 *
 * A product photo, a brand logo and an expense receipt all went through a
 * button that gave no sign of life while a phone photo crawled up a Bangladeshi
 * connection. `uploadAdminImage` reports to `uploadProgressStore`, and this
 * reads it — so a screen gets the feedback without building any of it.
 */
export function DcUploadIndicator() {
  const tasks = useUploadProgressStore((s) => s.tasks)
  const clearFinished = useUploadProgressStore((s) => s.clearFinished)

  const settled = tasks.filter((t) => t.endedAt).length
  useEffect(() => {
    if (settled === 0) return
    const timer = window.setTimeout(clearFinished, LINGER_MS)
    return () => window.clearTimeout(timer)
    // `settled` changes whenever another upload lands, which restarts the wait
    // so a burst of uploads clears once rather than row by row.
  }, [settled, clearFinished])

  if (tasks.length === 0) return null

  const active = tasks.filter((t) => t.phase !== 'done' && t.phase !== 'error')
  const failed = tasks.filter((t) => t.phase === 'error')

  return (
    <div
      className="dc-upload-indicator"
      role="status"
      aria-live="polite"
      aria-label={
        active.length > 0
          ? `Uploading ${active.length} file${active.length === 1 ? '' : 's'}`
          : 'Uploads finished'
      }
    >
      <span className="dc-upload-indicator__head">
        <DcIcon
          name={failed.length > 0 ? 'icon-triangle-alert' : active.length > 0 ? 'icon-upload' : 'icon-check'}
          size={14}
        />
        {active.length > 0
          ? `Uploading ${active.length} file${active.length === 1 ? '' : 's'}`
          : failed.length > 0
            ? `${failed.length} upload${failed.length === 1 ? '' : 's'} failed`
            : 'Uploads finished'}
      </span>

      <ul className="dc-upload-indicator__list">
        {tasks.slice(-4).map((task) => (
          <li key={task.id} className="dc-upload-indicator__row" data-phase={task.phase}>
            <span className="dc-upload-indicator__name" title={task.name}>
              {task.name}
            </span>
            <span className="dc-upload-indicator__meta">{phaseLabel(task)}</span>
            <span className="dc-upload-indicator__track" aria-hidden>
              <span
                className="dc-upload-indicator__bar"
                style={{
                  width:
                    task.phase === 'done' || task.phase === 'error'
                      ? '100%'
                      : `${Math.max(4, task.percent)}%`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
