'use client'

import { useState, type ReactNode } from 'react'
import { DcIcon } from '@/components/dc/DcIcon'

/**
 * AI helpers for the Add product page, after Shopify's own two:
 *
 * - Shopify Magic: a sparkle in the description editor's toolbar that writes a
 *   suggestion the merchant keeps or throws away (`MagicDescriptionField`).
 * - Sidekick: "what are you selling?" — one line in, and the empty fields of
 *   the page are filled in (`AiAssistantBody`).
 *
 * Both call the real product copywriter (`POST /ai-product-agent/generate`).
 * Nothing here writes to the catalog; the page saves only when it is published.
 */

/** Tones offered by Shopify Magic for product copy. */
export const AI_TONES = ['Sophisticated', 'Expert', 'Persuasive', 'Supportive', 'Playful', 'Daring'] as const
export type AiTone = (typeof AI_TONES)[number]

export type AiCopySuggestion = { en?: string; bn?: string }

/** A language tab on the description editor. */
export type DescriptionLang = { id: string; label: string; filled: boolean }

function ToneSelect({
  value,
  onChange,
  disabled,
  compact,
}: {
  value: AiTone
  onChange: (next: AiTone) => void
  disabled?: boolean
  compact?: boolean
}) {
  return (
    <select
      className={`dc-magic-tone${compact ? ' dc-magic-tone--compact' : ''}`}
      value={value}
      disabled={disabled}
      aria-label="Tone of voice"
      onChange={(e) => onChange(e.target.value as AiTone)}
    >
      {AI_TONES.map((tone) => (
        <option key={tone} value={tone}>
          {tone}
        </option>
      ))}
    </select>
  )
}

function Spinner() {
  return <span className="dc-magic-spinner" aria-hidden />
}

/**
 * Description with a Shopify-style editor frame. The label is a plain span, not
 * a `<label>`: a label wrapping the toolbar would forward clicks on its text to
 * the first button inside it — the AI button.
 */
export function MagicDescriptionField({
  label,
  textareaId,
  hasText,
  warning,
  brief,
  onBriefChange,
  tone,
  onToneChange,
  busy,
  blocked,
  suggestion,
  onGenerate,
  onKeep,
  onDiscard,
  langs,
  lang,
  onLang,
  toolbarExtra,
  children,
}: {
  label: string
  textareaId: string
  hasText: boolean
  warning?: string | null | undefined
  brief: string
  onBriefChange: (next: string) => void
  tone: AiTone
  onToneChange: (next: AiTone) => void
  busy: boolean
  /** Another AI request is running — this one waits. */
  blocked?: boolean
  suggestion: AiCopySuggestion | null
  onGenerate: () => void
  onKeep: () => void
  onDiscard: () => void
  /** English / Bangla tabs: one editor, one language at a time. */
  langs?: DescriptionLang[]
  lang?: string
  onLang?: (id: string) => void
  /** Extra tool for the chosen language (e.g. the Bangla polish). */
  toolbarExtra?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const showPanel = open && !busy && !suggestion

  const generate = () => {
    setOpen(false)
    onGenerate()
  }

  return (
    <div className={`dc-pform-field${warning ? ' dc-pform-field--warn' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <label className="dc-pform-label dc-magic-label" htmlFor={textareaId}>
        {label}
      </label>
      <div className="dc-magic-editor" data-busy={busy ? 'true' : 'false'}>
        <div className="dc-magic-editor__bar">
          <button
            type="button"
            className="dc-magic-trigger"
            aria-expanded={showPanel}
            disabled={busy || blocked}
            onClick={() => setOpen((v) => !v)}
          >
            <DcIcon name="icon-sparkles" size={15} />
            <span>{hasText ? 'Improve with AI' : 'Write with AI'}</span>
          </button>
          <span className="dc-magic-editor__tools">
            {toolbarExtra}
            {langs && langs.length > 1 ? (
              <span className="dc-magic-langs" role="tablist" aria-label="Description language">
                {langs.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="tab"
                    aria-selected={lang === l.id}
                    className="dc-magic-lang"
                    onClick={() => onLang?.(l.id)}
                    title={l.filled ? `${l.label} written` : `${l.label} empty`}
                  >
                    {l.label}
                    <span className="dc-magic-lang__dot" data-filled={l.filled ? 'true' : 'false'} aria-hidden />
                  </button>
                ))}
              </span>
            ) : (
              <span className="dc-magic-editor__hint">English</span>
            )}
          </span>
        </div>

        {showPanel ? (
          <div className="dc-magic-panel" role="group" aria-label="Generate description">
            <div className="dc-magic-panel__head">
              <span className="dc-magic-panel__title">
                <DcIcon name="icon-sparkles" size={14} />
                {hasText ? 'Improve description' : 'Generate description'}
              </span>
              <button
                type="button"
                className="dc-magic-icon-btn"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <DcIcon name="icon-x" size={14} />
              </button>
            </div>
            <label className="dc-magic-panel__field">
              <span>Special instructions</span>
              <textarea
                rows={2}
                value={brief}
                onChange={(e) => onBriefChange(e.target.value)}
                placeholder="Fabric, fit, occasion, what makes it special (optional)"
              />
            </label>
            <div className="dc-magic-panel__row">
              <label className="dc-magic-panel__field dc-magic-panel__field--inline">
                <span>Tone of voice</span>
                <ToneSelect value={tone} onChange={onToneChange} />
              </label>
              <span className="dc-magic-panel__actions">
                <button type="button" className="dc-magic-btn dc-magic-btn--plain" onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="dc-magic-btn dc-magic-btn--magic" onClick={generate}>
                  <DcIcon name="icon-sparkles" size={14} />
                  Generate
                </button>
              </span>
            </div>
            <span className="dc-magic-panel__foot">
              {hasText
                ? 'Polishes what you wrote, keeps every fact, and writes the Bangla copy too.'
                : 'Uses the title, details and your note. Writes English and Bangla.'}
            </span>
          </div>
        ) : null}

        {busy ? (
          <div className="dc-magic-status" role="status">
            <Spinner />
            Generating…
          </div>
        ) : null}

        {suggestion ? (
          <div className="dc-magic-suggestion" role="region" aria-label="AI suggestion">
            <span className="dc-magic-suggestion__tag">
              <DcIcon name="icon-sparkles" size={13} />
              Suggestion
            </span>
            {suggestion.en ? <p className="dc-magic-suggestion__text">{suggestion.en}</p> : null}
            {suggestion.bn ? (
              <p className="dc-magic-suggestion__text" lang="bn">
                {suggestion.bn}
              </p>
            ) : null}
            <span className="dc-magic-suggestion__actions">
              <button type="button" className="dc-magic-btn dc-magic-btn--primary" onClick={onKeep}>
                Keep
              </button>
              <button
                type="button"
                className="dc-magic-btn dc-magic-btn--secondary"
                disabled={blocked}
                onClick={onGenerate}
              >
                <DcIcon name="icon-rotate-ccw" size={13} />
                Try again
              </button>
              <button type="button" className="dc-magic-btn dc-magic-btn--plain" onClick={onDiscard}>
                Discard
              </button>
            </span>
          </div>
        ) : null}

        <div className="dc-magic-editor__body">{children}</div>
      </div>
      {warning ? <span className="dc-magic-warning">{warning}</span> : null}
    </div>
  )
}

/** Sidekick-style helper for the side column. */
export function AiAssistantBody({
  brief,
  onBriefChange,
  tone,
  onToneChange,
  busy,
  blocked,
  filled,
  onFill,
  onUndo,
  onWriteWithoutAi,
  children,
}: {
  brief: string
  onBriefChange: (next: string) => void
  tone: AiTone
  onToneChange: (next: AiTone) => void
  busy: boolean
  blocked?: boolean
  /** Labels of the fields the last fill changed, or null. */
  filled: string[] | null
  onFill: () => void
  onUndo: () => void
  onWriteWithoutAi: () => void
  children?: ReactNode
}) {
  return (
    <div className="dc-ai-assist">
      <div className="dc-ai-assist__msg">
        <span className="dc-ai-assist__avatar" aria-hidden>
          <DcIcon name="icon-sparkles" size={14} />
        </span>
        <p>
          What are you selling? Tell me in a line or two and I’ll fill in the title, description,
          Bangla copy, tags and SEO.
        </p>
      </div>

      <div className="dc-ai-assist__composer" data-busy={busy ? 'true' : 'false'}>
        <textarea
          rows={3}
          value={brief}
          onChange={(e) => onBriefChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy && !blocked) {
              e.preventDefault()
              onFill()
            }
          }}
          placeholder="e.g. Red Jamdani saree, soft cotton, for Eid"
          aria-label="Describe the product for AI"
          disabled={busy}
        />
        <div className="dc-ai-assist__composer-bar">
          <ToneSelect value={tone} onChange={onToneChange} disabled={busy} compact />
          <button
            type="button"
            className="dc-magic-btn dc-magic-btn--magic"
            onClick={onFill}
            disabled={busy || blocked}
          >
            {busy ? <Spinner /> : <DcIcon name="icon-sparkles" size={14} />}
            {busy ? 'Writing…' : 'Fill in for me'}
          </button>
        </div>
      </div>

      {filled && filled.length > 0 ? (
        <div className="dc-ai-assist__done" role="status">
          <DcIcon name="icon-check" size={14} />
          <span>
            Filled in {filled.join(', ')}. Check it — nothing is saved until you publish.
          </span>
          <button type="button" className="dc-ai-assist__undo" onClick={onUndo}>
            Undo
          </button>
        </div>
      ) : null}

      <button type="button" className="dc-ai-assist__alt" onClick={onWriteWithoutAi} disabled={busy}>
        Write a draft without AI
      </button>

      {children}
    </div>
  )
}
