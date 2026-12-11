import {
  ensureEssentialHeaderDepartments,
  mergeHeaderNav,
  mergeStorefrontConfig,
  PRIMARY_SMTP_ACCOUNT_ID,
  PUBLIC_STOREFRONT_CONFIG_KEYS,
  toPublicStorefrontConfig,
  shouldHideEmptyNavNode,
  isAlwaysOnMenuDepartment,
  smtpPoolNeedsPrimarySync,
  displaySmtpAccounts,
  upsertPrimarySmtpAccount,
} from './storefront-config'

describe('storefront header navigation', () => {
  it('keeps admin order, removals, and visibility exactly', () => {
    const current = [
      {
        label: 'Kids',
        href: '/c/kids',
        megaMenu: { categories: [{ label: 'Fixture', href: '/fixture' }], heroes: [] },
      },
      { label: 'Shop', href: '/shop' },
    ]
    const incoming = [
      { label: 'Journal', href: '/editorial', hidden: true },
      { label: 'Shop all', href: '/shop' },
    ]

    expect(mergeHeaderNav(current, incoming)).toEqual(incoming)
  })

  it('does not restore removed default links while merging stored settings', () => {
    const config = mergeStorefrontConfig({
      headerNav: [{ label: 'Only shop', href: '/shop' }],
    })

    expect(config.headerNav).toEqual([{ label: 'Only shop', href: '/shop' }])
  })

  it('persists a custom homepage section order', () => {
    const config = mergeStorefrontConfig({
      homepage: {
        hero: true,
        order: ['catalog', 'hero', 'newsletter'],
      },
    })
    expect(config.homepage?.order?.[0]).toBe('catalog')
    expect(config.homepage?.order).toContain('marquee')
  })

  it('keeps saved global SEO meta title and description', () => {
    const config = mergeStorefrontConfig({
      seo: {
        metaTitle: 'SPLARO | Custom title',
        metaDescription: 'Custom description for search.',
      },
    })

    expect(config.seo).toEqual({
      metaTitle: 'SPLARO | Custom title',
      metaDescription: 'Custom description for search.',
      googleSiteVerification: '',
    })
  })

  it('heal-on-read re-injects Accessories after Footwear', () => {
    const healed = ensureEssentialHeaderDepartments([
      { label: 'Shop', href: '/shop' },
      { label: 'Men', href: '/collections/men' },
      { label: 'Footwear', href: '/collections/footwear' },
    ])
    const accessoriesIdx = healed.findIndex((l) => l.href === '/accessories')
    const footwearIdx = healed.findIndex((l) => /footwear/i.test(l.href) || l.label === 'Footwear')
    expect(accessoriesIdx).toBeGreaterThan(-1)
    expect(accessoriesIdx).toBe(footwearIdx + 1)
    expect(healed[accessoriesIdx]?.label).toBe('Accessories')
  })

  it('heal-on-read keeps an owner hide on Accessories and accepts /c/accessories alias', () => {
    const healed = ensureEssentialHeaderDepartments([
      { label: 'Shop', href: '/shop' },
      { label: 'Accessories', href: '/c/accessories', hidden: true },
    ])
    const acc = healed.filter((l) => l.label === 'Accessories')
    expect(acc).toHaveLength(1)
    expect(acc[0]?.hidden).toBe(true)
    expect(acc[0]?.href).toBe('/accessories')
  })

  it('heal-on-read never un-hides a department the owner switched off', () => {
    const healed = ensureEssentialHeaderDepartments([
      { label: 'Shop', href: '/shop' },
      { label: 'Men', href: '/c/men', hidden: true },
      { label: 'Kids', href: '/c/kids', hidden: true },
    ])
    expect(healed.find((l) => l.href === '/c/men')?.hidden).toBe(true)
    expect(healed.find((l) => l.href === '/c/kids')?.hidden).toBe(true)
  })
})

describe('primary SMTP delivery pool', () => {
  const smtp = {
    enabled: true,
    host: 'smtp.hostinger.com',
    port: 587,
    secure: false,
    user: 'noreply@splaro.co',
    password: 'secret',
    fromName: 'SPLARO',
    fromEmail: 'noreply@splaro.co',
    replyTo: 'support@splaro.co',
  }

  it('does not persist a pool row without a password', () => {
    expect(upsertPrimarySmtpAccount({ ...smtp, password: '' }, [])).toEqual([])
    expect(smtpPoolNeedsPrimarySync({ ...smtp, password: '' }, [])).toBe(false)
  })

  it('shows the Notifications mailbox in the pool UI without a stored password', () => {
    const visible = displaySmtpAccounts({ ...smtp, password: '' }, [])
    expect(visible).toHaveLength(1)
    expect(visible[0]?.id).toBe(PRIMARY_SMTP_ACCOUNT_ID)
    expect(visible[0]?.user).toBe('noreply@splaro.co')
  })

  it('upserts smtp-primary from the Notifications mailbox', () => {
    const pool = upsertPrimarySmtpAccount(smtp, [])
    expect(pool).toHaveLength(1)
    expect(pool[0]?.id).toBe(PRIMARY_SMTP_ACCOUNT_ID)
    expect(pool[0]?.password).toBe('secret')
    expect(pool[0]?.priority).toBe(1)
    expect(smtpPoolNeedsPrimarySync(smtp, [])).toBe(true)
    expect(smtpPoolNeedsPrimarySync(smtp, pool)).toBe(false)
  })

  it('keeps extra failover accounts behind the primary', () => {
    const pool = upsertPrimarySmtpAccount(smtp, [
      {
        ...smtp,
        id: 'smtp-backup',
        label: 'backup',
        priority: 1,
        password: 'other',
        user: 'hello@splaro.co',
      },
    ])
    expect(pool.map((row) => row.id)).toEqual([PRIMARY_SMTP_ACCOUNT_ID, 'smtp-backup'])
    expect(pool[1]?.priority).toBe(2)
  })
})

describe('hideEmptyCategories', () => {
  it('defaults on when menuOverrides omit the flag', () => {
    const config = mergeStorefrontConfig({ menuOverrides: { autoSync: true, departments: [] } })
    expect(config.menuOverrides?.hideEmptyCategories).toBe(true)
  })

  it('hides empty departments unless force-visible', () => {
    expect(
      shouldHideEmptyNavNode({ hideEmptyCategories: true, forceVisible: false, productCount: 0 }),
    ).toBe(true)
    expect(
      shouldHideEmptyNavNode({ hideEmptyCategories: true, forceVisible: true, productCount: 0 }),
    ).toBe(false)
    expect(
      shouldHideEmptyNavNode({ hideEmptyCategories: false, productCount: 0 }),
    ).toBe(false)
  })

  it('keeps the five storefront departments on-menu when empty', () => {
    for (const slug of ['women', 'men', 'kids', 'footwear', 'accessories'] as const) {
      expect(isAlwaysOnMenuDepartment(slug)).toBe(true)
      expect(
        shouldHideEmptyNavNode({
          hideEmptyCategories: true,
          forceVisible: isAlwaysOnMenuDepartment(slug),
          productCount: 0,
        }),
      ).toBe(false)
    }
    expect(isAlwaysOnMenuDepartment('new-arrivals')).toBe(false)
    expect(
      shouldHideEmptyNavNode({ hideEmptyCategories: true, forceVisible: false, productCount: 0 }),
    ).toBe(true)
  })
})

describe('toPublicStorefrontConfig', () => {
  // Shape of a production row: storefront copy next to secrets other modules
  // keep in the same JSON column.
  const stored = {
    footerTagline: 'Quiet luxury.',
    storeLabel: 'SPLARO',
    newsletter: { enabled: true, title: 'Join' },
    seo: { metaTitle: 'SPLARO', googleSiteVerification: 'gsc-token' },
    smtp: {
      enabled: true,
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'noreply@example.com',
      password: 'smtp-secret',
      fromName: 'SPLARO',
      fromEmail: 'noreply@example.com',
    },
    smtpAccounts: [{ id: 'smtp-primary', password: 'pool-secret' }],
    webhookEndpoints: [{ url: 'https://hooks.example.com/x', secret: 'whsec-secret' }],
    adminRolePermissions: { STAFF: [{ module: 'orders', view: true }] },
    menuOverrides: { autoSync: true, departments: [] },
    shippingZones: { dhakaSameDay: true, outsideDhaka: true },
    catalog: { autoGenerateSku: true },
    footwear: { heroTitle: 'Walk' },
    dailyRevenueGoal: 50000,
    activeProductId: 'prod_123',
  }

  it('drops SMTP credentials, webhooks, role matrix and every other server-only key', () => {
    const result = toPublicStorefrontConfig(mergeStorefrontConfig(stored))

    for (const key of [
      'smtp',
      'smtpAccounts',
      'webhookEndpoints',
      'adminRolePermissions',
      'menuOverrides',
      'shippingZones',
      'catalog',
      'footwear',
      'dailyRevenueGoal',
      'activeProductId',
    ]) {
      expect(result).not.toHaveProperty(key)
    }
    const serialized = JSON.stringify(result)
    expect(serialized).not.toMatch(/secret/)
    expect(serialized).not.toMatch(/smtp/i)
  })

  it('returns only allow-listed keys and keeps their merged values', () => {
    const merged = mergeStorefrontConfig(stored)
    const result = toPublicStorefrontConfig(merged)

    expect(Object.keys(result).sort()).toEqual(
      PUBLIC_STOREFRONT_CONFIG_KEYS.filter((key) => merged[key] !== undefined).sort(),
    )
    expect(result.footerTagline).toBe('Quiet luxury.')
    expect(result.newsletter).toEqual(merged.newsletter)
    expect(result.headerNav).toEqual(merged.headerNav)
    expect(result.seo?.googleSiteVerification).toBe('gsc-token')
  })
})
