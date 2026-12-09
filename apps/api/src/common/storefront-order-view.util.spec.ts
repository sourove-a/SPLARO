import {
  maskEmailAddress,
  maskPersonName,
  maskPhoneNumber,
  toTrackingOrders,
  viewerOwnsOrder,
} from './storefront-order-view.util'

const DOT = '•'

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord_internal_1',
    invoiceNumber: 'SPL-1012',
    status: 'CONFIRMED',
    createdAt: new Date('2026-09-03T08:14:00Z'),
    updatedAt: new Date('2026-09-03T09:00:00Z'),
    shippingName: 'Rahim Uddin',
    shippingPhone: '01712345678',
    shippingEmail: 'rahim@example.com',
    shippingAddress: 'House 9, Road 4, Dhanmondi',
    shippingCity: 'Dhaka',
    subtotal: 2000,
    deliveryCharge: 60,
    discount: 0,
    total: 2060,
    paymentMethod: 'Cash on Delivery',
    customerId: 'cus_rahim',
    items: [
      {
        productId: 'p1',
        productName: 'Cotton Saree',
        price: 2000,
        quantity: 1,
        image: '/img.webp',
        product: { slug: 'cotton-saree' },
      },
    ],
    courier: { trackingCode: 'SF123', trackingUrl: 'https://steadfast.com.bd/t/SF123' },
    ...overrides,
  }
}

beforeAll(() => {
  process.env.INVOICE_ACCESS_SECRET ??= 'test-invoice-secret-0123456789abcdef'
})

describe('masking helpers', () => {
  it('keeps the first letter of each name', () => {
    expect(maskPersonName('Rahim Uddin')).toBe(`R${DOT.repeat(4)} U${DOT.repeat(4)}`)
    expect(maskPersonName('  Al  ')).toBe(`A${DOT}`)
  })

  it('keeps the first and last three digits of a phone', () => {
    expect(maskPhoneNumber('01712345678')).toBe(`017${DOT.repeat(5)}678`)
    expect(maskPhoneNumber('')).toBe('')
  })

  it('keeps the first letter and the domain of an email', () => {
    expect(maskEmailAddress('rahim@example.com')).toBe(`r${DOT.repeat(3)}@example.com`)
    expect(maskEmailAddress('')).toBe('')
  })
})

describe('viewerOwnsOrder', () => {
  it('matches the signed-in customer row', () => {
    expect(viewerOwnsOrder(order(), { customerId: 'cus_rahim' })).toBe(true)
  })

  it('matches a session or OTP-proven phone in any format', () => {
    expect(viewerOwnsOrder(order(), { phone: '+8801712345678' })).toBe(true)
    expect(viewerOwnsOrder(order(), { provenPhone: '01712345678' })).toBe(true)
  })

  it('matches the email the order was placed with', () => {
    expect(viewerOwnsOrder(order(), { email: 'RAHIM@example.com' })).toBe(true)
  })

  it('does not match a stranger, or an empty viewer', () => {
    expect(viewerOwnsOrder(order(), {})).toBe(false)
    expect(
      viewerOwnsOrder(order(), { customerId: 'cus_other', phone: '01800000000', email: 'x@y.z' }),
    ).toBe(false)
  })
})

describe('toTrackingOrders', () => {
  it('hides who and where from someone who has not shown the order is theirs', () => {
    const [view] = toTrackingOrders([order()], {}) as Array<Record<string, unknown>>

    expect(view.detailsHidden).toBe(true)
    expect(view).not.toHaveProperty('invoiceAccessKey')
    expect(view.shippingAddress).toBe('')
    expect(view.shippingPhone).toBe(`017${DOT.repeat(5)}678`)
    const customer = view.customer as Record<string, string>
    expect(customer.address).toBe('')
    expect(customer.name).not.toContain('Rahim')
    expect(customer.phone).not.toContain('12345')
    expect(customer.email).not.toContain('rahim@')

    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain('Dhanmondi')
    expect(serialized).not.toContain('01712345678')
    expect(serialized).not.toContain('Rahim Uddin')
  })

  it('still shows where the parcel is: status, items, total, city, courier', () => {
    const [view] = toTrackingOrders([order()], {}) as Array<Record<string, unknown>>

    expect(view.status).toBe('CONFIRMED')
    expect(view.total).toBe(2060)
    expect(view.shippingCity).toBe('Dhaka')
    expect((view.items as unknown[]).length).toBe(1)
    expect((view.tracking as Record<string, string>).trackingNumber).toBe('SF123')
  })

  it('gives the owner the full order and the invoice key', () => {
    const [view] = toTrackingOrders([order()], { customerId: 'cus_rahim' }) as Array<
      Record<string, unknown>
    >

    expect(view.detailsHidden).toBeUndefined()
    expect(typeof view.invoiceAccessKey).toBe('string')
    expect(view.shippingAddress).toBe('House 9, Road 4, Dhanmondi')
  })

  it('decides per order, so a shared phone shows only the viewer’s own in full', () => {
    const mine = order()
    const theirs = order({ invoiceNumber: 'SPL-1013', customerId: 'cus_other', shippingEmail: null })
    const views = toTrackingOrders([mine, theirs], { customerId: 'cus_rahim' }) as Array<
      Record<string, unknown>
    >

    expect(views[0]?.detailsHidden).toBeUndefined()
    expect(views[1]?.detailsHidden).toBe(true)
  })
})
