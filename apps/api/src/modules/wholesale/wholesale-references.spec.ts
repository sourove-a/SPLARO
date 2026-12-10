import { sanitizeReferenceLinks } from './wholesale.service'

describe('sanitizeReferenceLinks', () => {
  it('keeps http(s) links, normalised and deduped', () => {
    expect(
      sanitizeReferenceLinks([
        'https://instagram.com/p/abc',
        ' https://instagram.com/p/abc ',
        'http://drive.google.com/x',
      ]),
    ).toEqual(['https://instagram.com/p/abc', 'http://drive.google.com/x'])
  })

  it('drops other schemes, junk and over-long values', () => {
    expect(
      sanitizeReferenceLinks([
        'javascript:alert(1)',
        'data:text/html,hi',
        'not a url',
        `https://x.com/${'a'.repeat(600)}`,
        '',
      ]),
    ).toEqual([])
  })

  it('caps at six links', () => {
    const many = Array.from({ length: 9 }, (_, i) => `https://example.com/${i}`)
    expect(sanitizeReferenceLinks(many)).toHaveLength(6)
  })
})
