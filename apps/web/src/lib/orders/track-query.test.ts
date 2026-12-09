import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseTrackQuery } from './track-query'

describe('parseTrackQuery', () => {
  it('reads a local mobile number as a phone', () => {
    assert.deepEqual(parseTrackQuery('01712345678'), { kind: 'phone', phone: '01712345678' })
  })

  it('accepts the ways people write a Bangladesh mobile', () => {
    for (const input of ['+880 1712-345678', '8801712345678', '1712345678', ' 017 1234 5678 ']) {
      assert.deepEqual(parseTrackQuery(input), { kind: 'phone', phone: '01712345678' }, input)
    }
  })

  it('reads order codes in any case or spacing', () => {
    for (const input of ['SPL-1001', 'spl1001', 'spl 1001', 'Spl_1001', '#SPL-1001']) {
      assert.deepEqual(parseTrackQuery(input), { kind: 'order', ref: 'SPL-1001' }, input)
    }
    assert.deepEqual(parseTrackQuery('drop-1007'), { kind: 'order', ref: 'DROP-1007' })
  })

  it('refuses bare digits, which could be SPL-1001 or DROP-1001', () => {
    const result = parseTrackQuery('1001')
    assert.equal(result.kind, 'invalid')
    assert.match(result.kind === 'invalid' ? result.error : '', /SPL-1001/)
  })

  it('treats a short number starting with 0 as an unfinished phone, not an order', () => {
    const result = parseTrackQuery('01712')
    assert.equal(result.kind, 'invalid')
  })

  it('rejects a long number that is not a valid mobile', () => {
    const result = parseTrackQuery('02123456789')
    assert.equal(result.kind, 'invalid')
  })

  it('asks for a number when the box is empty', () => {
    assert.equal(parseTrackQuery('   ').kind, 'invalid')
  })

  it('rejects text that is neither', () => {
    assert.equal(parseTrackQuery('my order').kind, 'invalid')
  })
})
