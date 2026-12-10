import { AdminTelegramHubService } from './admin-telegram-hub.service'

describe('notifyWholesaleInquiry', () => {
  it('sends every application detail with links to Telegram', async () => {
    const sent: string[] = []
    const hub = new AdminTelegramHubService(
      {} as never,
      { sendToStore: async (_store: string, message: string) => void sent.push(message) } as never,
      { notifyInApp: async () => undefined } as never,
    )

    await hub.notifyWholesaleInquiry('store-1', {
      fullName: 'Rafiq <Hasan>',
      companyName: 'Rafiq Fashion',
      industry: 'Boutique',
      country: 'Bangladesh',
      phone: '+8801711000000',
      email: 'buy@rafiq.com',
      monthlyQuantity: '200 – 500 pcs',
      message: 'Need M and L only',
      referenceCode: 'WS-000042',
      targetLaunch: new Date('2027-01-15T00:00:00Z'),
      imageUrls: ['/uploads/wholesale/a.jpg'],
      referenceLinks: ['https://instagram.com/p/abc'],
      products: [{ name: 'Pink Saree', slug: 'pink-saree' }],
    })

    const msg = sent[0] ?? ''
    expect(msg).toContain('WS-000042')
    expect(msg).toContain('Rafiq &lt;Hasan&gt;')
    expect(msg).toContain('https://wa.me/8801711000000')
    expect(msg).toContain('200 – 500 pcs')
    expect(msg).toContain('Needed by 15 Jan 2027')
    expect(msg).toContain('/products/pink-saree')
    expect(msg).toContain('/uploads/wholesale/a.jpg')
    expect(msg).toContain('https://instagram.com/p/abc')
    expect(msg).toContain('Need M and L only')
    expect(msg).toContain('/dashboard/wholesale-leads')
  })

  it('adds 880 to a local number for the WhatsApp link', async () => {
    const sent: string[] = []
    const hub = new AdminTelegramHubService(
      {} as never,
      { sendToStore: async (_store: string, message: string) => void sent.push(message) } as never,
      { notifyInApp: async () => undefined } as never,
    )
    await hub.notifyWholesaleInquiry('store-1', {
      fullName: 'A',
      industry: 'Boutique',
      country: 'Bangladesh',
      phone: '01711000000',
      productInterest: 'Pink Saree',
      products: [{ name: 'Pink Saree', slug: 'pink-saree' }],
    })
    expect(sent[0]).toContain('https://wa.me/8801711000000')
    expect(sent[0]).not.toContain('🧵')
  })
})
