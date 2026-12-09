import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isNavActive } from './is-nav-active'

describe('isNavActive', () => {
  it('matches home only on home', () => {
    assert.equal(isNavActive('/', '/'), true)
    assert.equal(isNavActive('/shop', '/'), false)
  })

  it('matches a section and the pages under it', () => {
    assert.equal(isNavActive('/shop', '/shop'), true)
    assert.equal(isNavActive('/shop/sale', '/shop'), true)
    assert.equal(isNavActive('/shopping', '/shop'), false)
  })

  it('treats /collections/<slug> and the /c/<slug> it redirects to as one page', () => {
    assert.equal(isNavActive('/c/women', '/collections/women'), true)
    assert.equal(isNavActive('/c/women', '/c/women'), true)
    assert.equal(isNavActive('/collections/women', '/c/women'), true)
    assert.equal(isNavActive('/c/womenswear', '/collections/women'), false)
    assert.equal(isNavActive('/c/men', '/collections/women'), false)
  })

  it('keeps a filtered link (?dept=…) from lighting up for every department', () => {
    assert.equal(isNavActive('/new-arrivals', '/new-arrivals?dept=men'), false)
  })

  it('never matches an empty link', () => {
    assert.equal(isNavActive('/shop', ''), false)
  })
})
