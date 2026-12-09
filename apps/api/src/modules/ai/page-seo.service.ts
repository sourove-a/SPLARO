import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { ModelRouter } from '../agent/providers/model-router'

/** Content surfaces the page SEO writer knows how to talk about. */
export const PAGE_SEO_KINDS = ['blog', 'page', 'landing', 'legal'] as const
export type PageSeoKind = (typeof PAGE_SEO_KINDS)[number]

export type PageSeoInput = {
  kind: PageSeoKind
  title: string
  content: string
  excerpt?: string
  slug?: string
}

export type PageSeoFaq = { question: string; answer: string }

export type PageSeoResult = {
  metaTitle: string
  metaDescription: string
  excerpt: string
  keywords: string[]
  /** Short direct answer an AI search engine can quote (AEO). */
  answer: string
  faq: PageSeoFaq[]
  model: string
}

const META_TITLE_MAX = 60
const META_DESC_MAX = 155
const EXCERPT_MAX = 220
const ANSWER_MAX = 320
const CONTENT_SAMPLE_MAX = 6000
const FAQ_MAX = 5
const KEYWORDS_MAX = 8

const KIND_LABEL: Record<PageSeoKind, string> = {
  blog: 'a blog post',
  page: 'a site page',
  landing: 'a campaign landing page',
  legal: 'a legal / policy page',
}

/** Strip tags and collapse whitespace so the model reads the words, not the markup. */
export function plainText(value: string): string {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cut at a word boundary so a meta tag never ends mid-word. */
export function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/, '')
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Turns whatever JSON the model returned into a result the admin can trust:
 * every length limit enforced here, not left to the model.
 */
export function normalisePageSeo(raw: Record<string, unknown>, model: string): PageSeoResult {
  const faqRaw = Array.isArray(raw.faq) ? raw.faq : []
  const faq = faqRaw
    .map((row) => {
      const item = (row ?? {}) as Record<string, unknown>
      return { question: clip(str(item.question ?? item.q), 140), answer: clip(str(item.answer ?? item.a), 400) }
    })
    .filter((row) => row.question && row.answer)
    .slice(0, FAQ_MAX)

  const keywordsRaw: unknown[] = Array.isArray(raw.keywords)
    ? raw.keywords
    : typeof raw.keywords === 'string'
      ? raw.keywords.split(',')
      : []
  const seen = new Set<string>()
  const keywords = keywordsRaw
    .map((k) => str(k).toLowerCase())
    .filter((k) => k && !seen.has(k) && seen.add(k))
    .slice(0, KEYWORDS_MAX)

  return {
    metaTitle: clip(str(raw.metaTitle), META_TITLE_MAX),
    metaDescription: clip(str(raw.metaDescription), META_DESC_MAX),
    excerpt: clip(str(raw.excerpt), EXCERPT_MAX),
    keywords,
    answer: clip(str(raw.answer), ANSWER_MAX),
    faq,
    model,
  }
}

/**
 * Writes search copy for a content page — Google title and description, a
 * short excerpt, keywords, and an answer + FAQ block for AI search engines.
 *
 * Grounded on the page's own words only. With no AI key configured it throws;
 * it never returns canned copy.
 */
@Injectable()
export class PageSeoService {
  private readonly logger = new Logger(PageSeoService.name)

  constructor(private readonly modelRouter: ModelRouter) {}

  async generate(storeId: string, input: PageSeoInput): Promise<PageSeoResult> {
    if (!PAGE_SEO_KINDS.includes(input.kind)) {
      throw new BadRequestException(`Unknown page kind "${String(input.kind)}"`)
    }
    const title = str(input.title)
    const body = plainText(str(input.content)).slice(0, CONTENT_SAMPLE_MAX)
    if (!title && body.length < 40) {
      throw new BadRequestException('Write a title or some page text first — AI needs something to work from.')
    }

    const chain = await this.modelRouter.getFailoverChain(storeId, 'content')
    const messages = [
      {
        role: 'system' as const,
        content: [
          `You write search copy for ${KIND_LABEL[input.kind]} on SPLARO, a Bangladeshi fashion and footwear store (prices in BDT, customers in Bangladesh).`,
          'Use only facts found in the page title and text. Never invent prices, offers, materials, dates, guarantees or policies.',
          'Return a single JSON object — no prose, no code fences — with keys:',
          `metaTitle (at most ${META_TITLE_MAX} characters, ends with " | SPLARO" when it fits),`,
          `metaDescription (at most ${META_DESC_MAX} characters, plain and specific, one clear reason to click),`,
          `excerpt (at most ${EXCERPT_MAX} characters, a summary for listing pages),`,
          'keywords (array of 3–8 lowercase search phrases a Bangladeshi shopper would type),',
          `answer (at most ${ANSWER_MAX} characters: a direct, self-contained answer to the main question this page settles, written so an AI assistant can quote it),`,
          'faq (array of 3–5 { question, answer } pairs answered from the page text only; leave a question out rather than guess).',
          'Write in English. Keep SPLARO in capitals.',
        ].join(' '),
      },
      {
        role: 'user' as const,
        content: `Title: ${title || '(none)'}\n${input.slug ? `URL slug: ${str(input.slug)}\n` : ''}${input.excerpt ? `Current excerpt: ${str(input.excerpt)}\n` : ''}\nPage text:\n"""\n${body || '(empty)'}\n"""`,
      },
    ]

    const failures: string[] = []
    for (const candidate of chain) {
      try {
        const result = await candidate.provider.chat(messages, [], candidate.apiKey, candidate.providerOptions)
        const text = result.content?.trim()
        const json = text?.match(/\{[\s\S]*\}/)?.[0]
        if (!json) {
          failures.push(`${candidate.model}: no JSON`)
          continue
        }
        const parsed = normalisePageSeo(JSON.parse(json) as Record<string, unknown>, candidate.model)
        if (!parsed.metaTitle && !parsed.metaDescription) {
          failures.push(`${candidate.model}: empty result`)
          continue
        }
        return parsed
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'request failed'
        failures.push(`${candidate.model}: ${reason}`)
        this.logger.warn(`Page SEO failed on ${candidate.model} — ${reason}`)
      }
    }

    throw new BadRequestException(
      failures.length
        ? `AI could not write SEO copy — ${failures.join(' | ')}`
        : 'No AI API key configured. Add one in AI Command Brain.',
    )
  }
}
