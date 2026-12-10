import { buildInvoiceViewModel, type InvoiceOrder } from './invoice.helpers'
import { estimatePrintPageHeightMm, generateInvoiceHTML } from './invoice.template'

/** Prisma Decimal fields accept plain numbers here; the view model reads them with Number(). */
type Overrides = Record<string, unknown>

function order(overrides: Overrides = {}): InvoiceOrder {
  const item = {
    id: 'item-1',
    orderId: 'order-1',
    productId: 'product-1',
    variantId: 'variant-1',
    productName: 'Ruffle Dress',
    variantName: '4Y / Sky Blue',
    sku: '308-0009-01-4Y',
    productCode: '680280',
    image: null,
    price: 350,
    quantity: 1,
    subtotal: 350,
    variant: null,
  }
  return {
    id: 'order-1',
    storeId: 'store-1',
    invoiceNumber: 'SPL-1012',
    status: 'CONFIRMED',
    paymentStatus: 'UNPAID',
    paymentMethod: 'CASH_ON_DELIVERY',
    subtotal: 350,
    deliveryCharge: 60,
    discount: 0,
    total: 410,
    advanceAmount: 0,
    couponCode: null,
    isInsideDhaka: true,
    isSameDay: false,
    notes: null,
    adminNotes: null,
    shippingName: 'Customer Name',
    shippingPhone: '01700000000',
    shippingAddress: 'House 84, Road 12, Sector 13, Uttara, Dhaka 1230, Bangladesh',
    shippingCity: 'Dhaka',
    shippingDistrict: 'Dhaka',
    shippingDivision: 'Dhaka',
    shippingPostal: null,
    createdAt: new Date('2026-09-07T10:00:00Z'),
    courier: null,
    customer: { email: null },
    items: [item],
    ...overrides,
  } as unknown as InvoiceOrder
}

function model(overrides: Overrides = {}) {
  return buildInvoiceViewModel({ order: order(overrides), siteUrl: 'https://splaro.co' })
}

describe('invoice view model — bill info', () => {
  it('does not repeat a district the street line already names', () => {
    expect(model().customerAddress).toBe(
      'House 84, Road 12, Sector 13, Uttara, Dhaka 1230, Bangladesh',
    )
  })

  it('still adds the district when the street line does not name it', () => {
    expect(
      model({ shippingAddress: 'House 12, Road 4, Sector 7, Uttara', shippingCity: 'Uttara' })
        .customerAddress,
    ).toBe('House 12, Road 4, Sector 7, Uttara, Dhaka')
  })

  it('reads an unpaid COD order as cash to collect', () => {
    const m = model()
    expect(m.paymentLabel).toBe('Pay on delivery')
    expect(m.amountPaid).toBe(0)
    expect(m.amountDue).toBe(410)
    expect(m.stamp).toBe('')
    expect(m.paymentNote).toContain('410')
  })

  it('treats a PAID gateway order as settled even without an advance amount', () => {
    const m = model({ paymentMethod: 'BKASH', paymentStatus: 'PAID' })
    expect(m.amountPaid).toBe(410)
    expect(m.amountDue).toBe(0)
    expect(m.stamp).toBe('Paid')
    expect(m.paymentNote).toContain('bKash')
  })

  it('splits an advance from the amount still due on delivery', () => {
    const m = model({ advanceAmount: 100 })
    expect(m.paymentLabel).toBe('Advance paid')
    expect(m.amountPaid).toBe(100)
    expect(m.amountDue).toBe(310)
    expect(m.stamp).toBe('')
  })

  it('owes nothing on a cancelled order', () => {
    const m = model({ status: 'CANCELLED' })
    expect(m.amountDue).toBe(0)
    expect(m.stamp).toBe('Cancelled')
    expect(m.orderStatus).toBe('Cancelled')
  })

  it('shows a real courier booking with a readable provider name', () => {
    const m = model({
      courier: {
        provider: 'STEADFAST',
        status: 'BOOKED',
        consignmentId: '123456',
        trackingCode: 'SFR123',
      },
    })
    expect(m.courierLabel).toBe('Steadfast · SFR123')
  })

  it('never prints a DEV stub or a failed booking as tracking', () => {
    const stub = model({
      courier: { provider: 'STEADFAST', status: 'BOOKED', consignmentId: 'DEV-1', trackingCode: null },
    })
    const failed = model({
      courier: { provider: 'STEADFAST', status: 'FAILED', consignmentId: '987', trackingCode: 'X1' },
    })
    expect(stub.courierLabel).toBe('')
    expect(failed.courierLabel).toBe('')
  })

  it('labels same-day delivery', () => {
    expect(model({ isSameDay: true }).deliveryLabel).toBe(
      'Inside Dhaka · Same day',
    )
  })
})

describe('invoice HTML', () => {
  it('drops the redundant due date and the zero discount line', () => {
    const html = generateInvoiceHTML(model(), { showToolbar: true })
    expect(html).not.toContain('Due date')
    expect(html).not.toContain('Discount')
    expect(html).toContain('Total payable')
    expect(html).toContain('Ink-saver print')
  })

  it('shows the coupon discount and a PAID stamp when they apply', () => {
    const html = generateInvoiceHTML(
      model({
        paymentStatus: 'PAID',
        paymentMethod: 'BKASH',
        discount: 50,
        couponCode: 'EID50',
        total: 360,
      }),
      { showToolbar: false },
    )
    expect(html).toContain('EID50')
    expect(html).toContain('invoice-stamp--paid')
    expect(html).not.toContain('data-print="ink"')
  })

  it('escapes the customer note', () => {
    const html = generateInvoiceHTML(
      model({ notes: '<script>alert(1)</script>' }),
      { showToolbar: false },
    )
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('estimatePrintPageHeightMm', () => {
  it('sizes a one-item bill well under A4 and grows with optional blocks', () => {
    const plain = estimatePrintPageHeightMm(model())
    const busy = estimatePrintPageHeightMm(
      model({
        advanceAmount: 100,
        discount: 50,
        couponCode: 'EID50',
        notes: 'Please call before delivery and leave it with the guard if I do not answer.',
      }),
    )
    expect(plain).toBeLessThan(297)
    expect(busy).toBeGreaterThan(plain)
  })

  it('caps long orders at A4', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({
      ...order().items[0],
      id: `item-${index}`,
    }))
    expect(estimatePrintPageHeightMm(model({ items }))).toBe(297)
  })
})
