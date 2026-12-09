'use client'

import { useState } from 'react'

import { ApiError } from '@/lib/api/client'
import { generatePageSeo, type PageSeoKind, type PageSeoSuggestion } from '@/lib/api/page-seo'
import { toastFail, toastOk } from '@/lib/admin/feedback'

import { DcIcon } from './DcIcon'

const TITLE_MAX = 60
const DESC_MAX = 155

/**
 * Shopify's "Search engine listing" card for content pages: a Google preview
 * with character counts, plus "Write with AI" for the title and description
 * and an AI-answer (AEO) block — short answer and FAQ — for AI search.
 *
 * Nothing is applied until "Use" is pressed, and nothing here saves: the
 * page's own Save button does that, so the honesty rules stay with the form.
 */
export function DcSeoAssist({
  kind,
  title,
  content,
  excerpt,
  slug,
  path,
  metaTitle,
  metaDescription,
  onApply,
}: {
  kind: PageSeoKind
  title: string
  content: string
  excerpt?: string | undefined
  slug?: string | undefined
  /** Real storefront path shown in the preview, e.g. `/lp/eid-sale`. Left out when the page has no public URL. */
  path?: string | undefined
  metaTitle: string
  metaDescription: string
  /** Called with only the fields the operator chose to use. */
  onApply: (next: { metaTitle?: string; metaDescription?: string; excerpt?: string }) => void
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PageSeoSuggestion | null>(null)

  const shownTitle = metaTitle.trim() || title.trim() || 'Page title'
  const shownDesc = metaDescription.trim() || 'Add a description to see how this page might appear in search results.'
  const shownPath = (path ?? '').replace(/^\/+/, '').split('/').filter(Boolean).join(' › ')

  const run = async () => {
    setBusy(true)
    try {
      const next = await generatePageSeo({
        kind,
        title,
        content,
        ...(excerpt?.trim() ? { excerpt: excerpt.trim() } : {}),
        ...(slug?.trim() ? { slug: slug.trim() } : {}),
      })
      setResult(next)
    } catch (err) {
      toastFail(err instanceof ApiError || err instanceof Error ? err.message : 'AI could not write SEO copy')
    } finally {
      setBusy(false)
    }
  }

  const copyFaq = async () => {
    if (!result) return
    const text = [
      result.answer,
      ...result.faq.map((row) => `${row.question}\n${row.answer}`),
    ]
      .filter(Boolean)
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      toastOk('FAQ copied')
    } catch {
      toastFail('Could not copy — your browser blocked the clipboard')
    }
  }

  return (
    <section className="dc-seo-assist" aria-label="Search engine listing">
      <header className="dc-seo-assist__head">
        <span className="dc-seo-assist__title">Search engine listing</span>
        <button type="button" className="dc-seo-assist__magic" onClick={() => void run()} disabled={busy}>
          <DcIcon name="icon-sparkles" size={14} />
          {busy ? 'Writing…' : result ? 'Try again' : 'Write with AI'}
        </button>
      </header>

      <div className="dc-seo-assist__preview">
        <span className="dc-seo-assist__site">SPLARO</span>
        <span className="dc-seo-assist__url">splaro.co{shownPath ? ` › ${shownPath}` : ''}</span>
        <span className="dc-seo-assist__ptitle">{shownTitle}</span>
        <span className="dc-seo-assist__pdesc">{shownDesc}</span>
      </div>

      <div className="dc-seo-assist__counts">
        <span data-over={metaTitle.length > TITLE_MAX ? 'true' : undefined}>
          Title {metaTitle.length} of {TITLE_MAX}
        </span>
        <span data-over={metaDescription.length > DESC_MAX ? 'true' : undefined}>
          Description {metaDescription.length} of {DESC_MAX}
        </span>
      </div>

      {result ? (
        <div className="dc-seo-assist__result">
          <div className="dc-seo-assist__row">
            <div className="dc-seo-assist__pair">
              <span className="dc-seo-assist__label">Title</span>
              <span className="dc-seo-assist__text">{result.metaTitle || '—'}</span>
            </div>
            <button
              type="button"
              className="dc-seo-assist__use"
              disabled={!result.metaTitle}
              onClick={() => onApply({ metaTitle: result.metaTitle })}
            >
              Use
            </button>
          </div>
          <div className="dc-seo-assist__row">
            <div className="dc-seo-assist__pair">
              <span className="dc-seo-assist__label">Description</span>
              <span className="dc-seo-assist__text">{result.metaDescription || '—'}</span>
            </div>
            <button
              type="button"
              className="dc-seo-assist__use"
              disabled={!result.metaDescription}
              onClick={() => onApply({ metaDescription: result.metaDescription })}
            >
              Use
            </button>
          </div>
          {excerpt !== undefined && result.excerpt ? (
            <div className="dc-seo-assist__row">
              <div className="dc-seo-assist__pair">
                <span className="dc-seo-assist__label">Excerpt</span>
                <span className="dc-seo-assist__text">{result.excerpt}</span>
              </div>
              <button type="button" className="dc-seo-assist__use" onClick={() => onApply({ excerpt: result.excerpt })}>
                Use
              </button>
            </div>
          ) : null}
          <button
            type="button"
            className="dc-seo-assist__use dc-seo-assist__use--all"
            onClick={() =>
              onApply({
                ...(result.metaTitle ? { metaTitle: result.metaTitle } : {}),
                ...(result.metaDescription ? { metaDescription: result.metaDescription } : {}),
                ...(excerpt !== undefined && result.excerpt && !excerpt.trim() ? { excerpt: result.excerpt } : {}),
              })
            }
          >
            Use all
          </button>

          {result.keywords.length ? (
            <div className="dc-seo-assist__block">
              <span className="dc-seo-assist__label">Keywords</span>
              <div className="dc-seo-assist__chips">
                {result.keywords.map((k) => (
                  <span key={k} className="dc-seo-assist__chip">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {result.answer || result.faq.length ? (
            <div className="dc-seo-assist__block">
              <div className="dc-seo-assist__row">
                <span className="dc-seo-assist__label">AI answer &amp; FAQ</span>
                <button type="button" className="dc-seo-assist__use" onClick={() => void copyFaq()}>
                  Copy
                </button>
              </div>
              {result.answer ? <p className="dc-seo-assist__answer">{result.answer}</p> : null}
              {result.faq.map((row) => (
                <details key={row.question} className="dc-seo-assist__faq">
                  <summary>{row.question}</summary>
                  <p>{row.answer}</p>
                </details>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
