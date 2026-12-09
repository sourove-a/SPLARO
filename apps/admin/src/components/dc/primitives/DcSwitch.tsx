'use client'

/**
 * The one on/off switch in the admin. Every toggle renders this (or the
 * settings `Toggle` / `AdminSwitch`, which share its look in dc-primitives.css),
 * so "on" reads the same on every screen.
 */
export function DcSwitch({
  checked,
  onChange,
  label,
  disabled,
  busy,
}: {
  checked: boolean
  onChange: () => void
  label: string
  disabled?: boolean | undefined
  busy?: boolean | undefined
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onChange}
      className="dc-switch"
      data-on={checked ? 'true' : 'false'}
    >
      <span className="dc-switch__knob" aria-hidden />
    </button>
  )
}
