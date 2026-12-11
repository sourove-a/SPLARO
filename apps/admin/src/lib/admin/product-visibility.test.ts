import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { productVisibilityMessage } from './product-visibility'

describe('productVisibilityMessage', () => {
  it('hide: green only when every product moved to Draft', () => {
    assert.deepEqual(productVisibilityMessage('hide', 1, 1), {
      tone: 'ok',
      text: '1 product hidden from the store — moved to Draft',
    })
    assert.equal(productVisibilityMessage('hide', 3, 2).tone, 'warn')
    assert.equal(productVisibilityMessage('hide', 3, 0).tone, 'fail')
  })

  it('show: green only when every product is Active again', () => {
    assert.deepEqual(productVisibilityMessage('show', 2, 2), {
      tone: 'ok',
      text: '2 products back on the store — now Active',
    })
    assert.equal(productVisibilityMessage('show', 2, 1).tone, 'warn')
    const none = productVisibilityMessage('show', 1, 0)
    assert.equal(none.tone, 'fail')
    assert.match(none.text, /Nothing was shown/)
  })
})
