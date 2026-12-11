import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CATALOG_CHANNELS, isCollectionSlugAccessible } from '@splaro/types'
import { deriveShopFilterCategories } from '../catalog/shop-categories.ts'
import {
  applyMenuHidesToChannels,
  dropHiddenHeaderLinksFromFooter,
  hiddenHeaderPaths,
} from './menu-visibility.ts'

const channels = DEFAULT_CATALOG_CHANNELS.map((c) => ({ ...c }))

describe('applyMenuHidesToChannels', () => {
  it('unpublishes the channel behind a hidden department link', () => {
    const next = applyMenuHidesToChannels(channels, [
      { href: '/c/men', hidden: true },
      { href: '/c/women' },
    ])
    assert.equal(next.find((c) => c.slug === 'men')?.published, false)
    assert.equal(next.find((c) => c.slug === 'women')?.published, true)
    // The page and its sub-collections follow the channel.
    assert.equal(isCollectionSlugAccessible('men', next), false)
    assert.equal(isCollectionSlugAccessible('men-panjabi', next), false)
  })

  it('keeps Men\'s Shoes open when Men is hidden — men-footwear lives under Footwear', () => {
    const next = applyMenuHidesToChannels(channels, [
      { href: '/collections/men', hidden: true },
      { href: '/collections/women', hidden: true },
      { href: '/collections/kids', hidden: true },
    ])
    for (const slug of ['men-footwear', 'women-footwear', 'kids-footwear']) {
      assert.equal(isCollectionSlugAccessible(slug, next), true, slug)
    }
    const noFootwear = applyMenuHidesToChannels(next, [{ href: '/c/footwear', hidden: true }])
    assert.equal(isCollectionSlugAccessible('men-footwear', noFootwear), false)
    assert.equal(isCollectionSlugAccessible('kids-ghagra-lehenga', next), false)
  })

  it('matches /collections/, trailing slash and the /accessories page', () => {
    const next = applyMenuHidesToChannels(channels, [
      { href: '/collections/kids/', hidden: true },
      { href: '/accessories', hidden: true },
    ])
    assert.equal(next.find((c) => c.slug === 'kids')?.published, false)
    assert.equal(next.find((c) => c.slug === 'accessories')?.published, false)
  })

  it('leaves channels alone when nothing is hidden (same array back)', () => {
    assert.equal(applyMenuHidesToChannels(channels, [{ href: '/c/men' }]), channels)
  })

  it('never publishes a channel the owner unpublished elsewhere', () => {
    const off = channels.map((c) => (c.slug === 'footwear' ? { ...c, published: false } : c))
    const next = applyMenuHidesToChannels(off, [{ href: '/c/footwear', hidden: false }])
    assert.equal(next.find((c) => c.slug === 'footwear')?.published, false)
  })
})

describe('dropHiddenHeaderLinksFromFooter', () => {
  const groups = [
    {
      id: 'shop',
      title: 'Shop',
      links: [
        { label: 'Men', href: '/c/men' },
        { label: 'Women', href: '/c/women' },
      ],
    },
    { id: 'kids', title: 'Kids', links: [{ label: 'Kids', href: '/c/kids/' }] },
  ]

  it('drops hidden links and the groups they empty', () => {
    const next = dropHiddenHeaderLinksFromFooter(groups, [
      { href: '/c/men', hidden: true },
      { href: '/c/kids', hidden: true },
    ])
    assert.deepEqual(next, [
      { id: 'shop', title: 'Shop', links: [{ label: 'Women', href: '/c/women' }] },
    ])
  })

  it('never hides Home, even if a home link is flagged', () => {
    assert.equal(hiddenHeaderPaths([{ href: '/', hidden: true }]).size, 0)
  })
})

describe('deriveShopFilterCategories', () => {
  it('drops hidden departments from the Shop chips, even when all are hidden', () => {
    const allHidden = channels.map((c) => ({ ...c, published: false }))
    const products = [{ category: 'Men' }, { category: 'Women' }] as never[]
    assert.deepEqual(deriveShopFilterCategories(allHidden, products), ['All'])
  })
})
