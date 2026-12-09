import { BadRequestException } from '@nestjs/common'
import { PageSeoService, clip, normalisePageSeo, plainText } from './page-seo.service'

describe('page SEO copy', () => {
  it('cuts long text at a word boundary', () => {
    const out = clip('Premium leather sneakers for everyday comfort in Dhaka and beyond', 30)
    expect(out.length).toBeLessThanOrEqual(30)
    expect(out.endsWith(' ')).toBe(false)
    expect('Premium leather sneakers for everyday'.startsWith(out)).toBe(true)
  })

  it('reads words, not markup', () => {
    expect(plainText('<p>Hello&nbsp;<b>there</b></p><script>x()</script>')).toBe('Hello there')
  })

  it('enforces every limit and drops half-empty FAQ rows', () => {
    const r = normalisePageSeo(
      {
        metaTitle: 'x'.repeat(90),
        metaDescription: 'word '.repeat(60),
        keywords: 'Sneakers, sneakers, Loafers',
        faq: [{ question: 'Q1?', answer: 'A1' }, { question: 'Q2?' }, { q: 'Q3?', a: 'A3' }],
      },
      'test-model',
    )
    expect(r.metaTitle.length).toBeLessThanOrEqual(60)
    expect(r.metaDescription.length).toBeLessThanOrEqual(155)
    expect(r.keywords).toEqual(['sneakers', 'loafers'])
    expect(r.faq).toEqual([
      { question: 'Q1?', answer: 'A1' },
      { question: 'Q3?', answer: 'A3' },
    ])
    expect(r.model).toBe('test-model')
  })

  it('refuses an empty page instead of inventing copy', async () => {
    const router = { getFailoverChain: jest.fn() }
    const svc = new PageSeoService(router as never)
    await expect(svc.generate('store', { kind: 'blog', title: '', content: 'short' })).rejects.toBeInstanceOf(BadRequestException)
    expect(router.getFailoverChain).not.toHaveBeenCalled()
  })

  it('says so when no AI key is set', async () => {
    const router = { getFailoverChain: jest.fn().mockResolvedValue([]) }
    const svc = new PageSeoService(router as never)
    await expect(svc.generate('store', { kind: 'page', title: 'Shipping', content: '' })).rejects.toThrow('No AI API key configured')
  })

  it('falls through to the next model when one returns junk', async () => {
    const bad = { chat: jest.fn().mockResolvedValue({ content: 'sorry' }) }
    const good = {
      chat: jest.fn().mockResolvedValue({ content: '{"metaTitle":"Shipping | SPLARO","metaDescription":"How delivery works."}' }),
    }
    const router = {
      getFailoverChain: jest.fn().mockResolvedValue([
        { provider: bad, apiKey: 'k', model: 'a' },
        { provider: good, apiKey: 'k', model: 'b' },
      ]),
    }
    const svc = new PageSeoService(router as never)
    const r = await svc.generate('store', { kind: 'page', title: 'Shipping', content: 'We deliver across Bangladesh.' })
    expect(r.metaTitle).toBe('Shipping | SPLARO')
    expect(r.model).toBe('b')
  })
})
