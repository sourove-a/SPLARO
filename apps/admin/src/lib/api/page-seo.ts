import { apiFetch } from './client'

export type PageSeoKind = 'blog' | 'page' | 'landing' | 'legal'

export type PageSeoSuggestion = {
  metaTitle: string
  metaDescription: string
  excerpt: string
  keywords: string[]
  /** Short direct answer an AI assistant can quote (AEO). */
  answer: string
  faq: Array<{ question: string; answer: string }>
  model: string
}

/** Real AI call — `POST /ai-product-agent/page-seo`. Throws `ApiError` when no AI key or the model fails. */
export function generatePageSeo(input: {
  kind: PageSeoKind
  title: string
  content: string
  excerpt?: string
  slug?: string
}) {
  return apiFetch<PageSeoSuggestion>('/ai-product-agent/page-seo', {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: 60_000,
  })
}
