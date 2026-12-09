import { UnauthorizedException } from '@nestjs/common'
import { StorefrontController } from './storefront.controller'

jest.mock('../../common/store.util', () => ({
  resolveStoreId: jest.fn(async (_p: unknown, raw?: string) => raw ?? 'store-1'),
}))

const ORDER = {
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
  items: [],
  courier: null,
}

type SessionUser = { customerId?: string; phone?: string; email?: string } | null

function buildController(sessionUser: SessionUser = null) {
  const storefrontOrders = {
    findByInvoiceForTracking: jest.fn().mockResolvedValue(ORDER),
    listForUser: jest.fn().mockResolvedValue([ORDER]),
  }
  const storefrontAuth = { validateSession: jest.fn().mockResolvedValue(sessionUser) }
  const storefrontOtp = {
    assertPhoneAccess: jest.fn().mockRejectedValue(new UnauthorizedException('no proof')),
  }
  const prisma = {}
  const controller = Object.create(StorefrontController.prototype) as StorefrontController
  Object.assign(controller, { storefrontOrders, storefrontAuth, storefrontOtp, prisma })
  return { controller, storefrontOtp }
}

type TrackView = Record<string, unknown> & { customer: Record<string, string> }

async function track(
  controller: StorefrontController,
  query: { phone?: string; invoice?: string },
  session?: string,
  phoneAccess?: string,
) {
  const result = (await controller.trackOrders(
    'store-1',
    query.phone,
    query.invoice,
    undefined,
    undefined,
    undefined,
    session,
    phoneAccess,
  )) as { orders: TrackView[] }
  return result.orders
}

describe('Track Order privacy', () => {
  const otpFlag = process.env.STOREFRONT_PHONE_OTP_ENABLED

  beforeAll(() => {
    process.env.INVOICE_ACCESS_SECRET ??= 'test-invoice-secret-0123456789abcdef'
  })

  beforeEach(() => {
    delete process.env.STOREFRONT_PHONE_OTP_ENABLED
  })

  afterAll(() => {
    if (otpFlag === undefined) delete process.env.STOREFRONT_PHONE_OTP_ENABLED
    else process.env.STOREFRONT_PHONE_OTP_ENABLED = otpFlag
  })

  it('hides personal details from a guest who types an order number', async () => {
    const { controller } = buildController()
    const [view] = await track(controller, { invoice: 'SPL-1012' })

    expect(view?.detailsHidden).toBe(true)
    expect(view).not.toHaveProperty('invoiceAccessKey')
    expect(view?.customer.address).toBe('')
    expect(JSON.stringify(view)).not.toContain('Dhanmondi')
  })

  it('hides personal details from a guest who types a phone number', async () => {
    const { controller } = buildController()
    const [view] = await track(controller, { phone: '01712345678' })

    expect(view?.detailsHidden).toBe(true)
    expect(JSON.stringify(view)).not.toContain('01712345678')
  })

  it('does not unlock details just because the phone and order number both match', async () => {
    // A masked phone search lists order numbers, so knowing both proves nothing.
    const { controller } = buildController()
    const [view] = await track(controller, { phone: '01712345678', invoice: 'SPL-1012' })

    expect(view?.detailsHidden).toBe(true)
  })

  it('shows the full order to the signed-in owner', async () => {
    const { controller } = buildController({ customerId: 'cus_rahim', phone: '', email: '' })
    const [view] = await track(controller, { invoice: 'SPL-1012' }, 'session-token')

    expect(view?.detailsHidden).toBeUndefined()
    expect(typeof view?.invoiceAccessKey).toBe('string')
    expect(view?.customer.address).toBe('House 9, Road 4, Dhanmondi')
  })

  it('keeps details hidden from a signed-in shopper who does not own the order', async () => {
    const { controller } = buildController({
      customerId: 'cus_other',
      phone: '01800000000',
      email: 'other@example.com',
    })
    const [view] = await track(controller, { invoice: 'SPL-1012' }, 'session-token')

    expect(view?.detailsHidden).toBe(true)
  })

  it('shows the full order after the phone is proven by OTP', async () => {
    process.env.STOREFRONT_PHONE_OTP_ENABLED = 'true'
    const { controller, storefrontOtp } = buildController()
    storefrontOtp.assertPhoneAccess.mockResolvedValue(undefined)

    const [view] = await track(controller, { phone: '01712345678' }, undefined, 'otp-proof')

    expect(view?.detailsHidden).toBeUndefined()
  })

  it('still asks for OTP on a phone search when OTP is switched on', async () => {
    process.env.STOREFRONT_PHONE_OTP_ENABLED = 'true'
    const { controller } = buildController()

    await expect(track(controller, { phone: '01712345678' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    )
  })
})
