import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { createE2eApp } from './test-app.bootstrap'

describe('SPLARO API (e2e)', () => {
  let app: INestApplication

  beforeAll(async () => {
    app = await createE2eApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('GET /api/v1 — API index', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/').expect(200)

    expect(res.body.service).toBe('splaro-api')
    expect(res.body.status).toBe('ok')
    expect(res.body.docs?.health).toBe('/api/v1/health')
  })

  it('GET /api/v1/health — liveness probe', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200)

    expect(res.body.status).toBe('ok')
    expect(res.body.database).toBeUndefined()
  })

  it('GET /api/v1/health/full — requires auth or internal secret', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/full').expect(401)
  })

  it('GET /api/v1/health/full — infrastructure summary with internal secret', async () => {
    const secret = process.env.INTERNAL_HEALTH_SECRET
    expect(secret).toBeTruthy()

    const res = await request(app.getHttpServer())
      .get('/api/v1/health/full')
      .set('x-splaro-internal', secret as string)
      .expect(200)

    expect(res.body.service).toBe('splaro-api')
    expect(res.body.summary?.total).toBeGreaterThan(0)
    expect(Array.isArray(res.body.checks)).toBe(true)
  })

  it('GET /api/v1/health/full — internal secret from a public IP is not Super Admin', async () => {
    const secret = process.env.INTERNAL_HEALTH_SECRET
    expect(secret).toBeTruthy()

    await request(app.getHttpServer())
      .get('/api/v1/health/full')
      .set('x-splaro-internal', secret as string)
      .set('x-forwarded-for', '203.0.113.10')
      .expect(401)
  })

  it('POST /api/v1/admin/auth/login-method — unknown email stays password path client-side', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login-method')
      .send({ email: 'nobody@example.com' })
      .expect(201)

    expect(res.body.method).toBe('password')
    expect(res.body.exists).toBeUndefined()
  })

  it('GET /api/v1/storefront/settings — public storefront config', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/storefront/settings')
      .query({ storeId: 'splaro' })
      .expect(200)

    expect(res.body.store?.name).toBe('SPLARO')
    expect(res.body.shipping).toBeDefined()
    expect(res.body.config?.headerNav).toBeDefined()
    // storefrontConfig also stores server-only data; none of it may be public.
    for (const key of ['smtp', 'smtpAccounts', 'webhookEndpoints', 'adminRolePermissions']) {
      expect(res.body.config).not.toHaveProperty(key)
    }
  })

  it('POST /api/v1/admin/auth/login — rejects invalid email (ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: 'not-an-email' })
      .expect(400)

    expect(res.body.statusCode).toBe(400)
    expect(res.body.path).toContain('/admin/auth/login')
    expect(res.body.timestamp).toBeDefined()
  })

  it('POST /api/v1/admin/auth/login — requires Telegram token', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: 'splaro.bd@gmail.com' })
      .expect(401)

    expect(res.body.statusCode).toBe(401)
    expect(res.body.message).toMatch(/Telegram login token required/i)
  })

  it('POST /api/v1/admin/auth/login — unknown email is rejected', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: 'nobody@example.com' })
      .expect(401)

    expect(res.body.message).toMatch(/Only invited admin emails can sign in/i)
  })

  it('POST /api/v1/telegram-webhook — rejects missing secret', async () => {
    await request(app.getHttpServer()).post('/api/v1/telegram-webhook').send({}).expect(401)
  })

  it('POST /api/v1/storefront/auth/otp/send — validates phone length', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/storefront/auth/otp/send')
      .query({ storeId: 'splaro' })
      .send({ phone: '123' })
      .expect(400)

    expect(res.body.statusCode).toBe(400)
    expect(Array.isArray(res.body.message) ? res.body.message.join(' ') : res.body.message).toMatch(
      /phone/i,
    )
  })

  const checkoutPayload = {
    customer: {
      name: 'Guest Buyer',
      phone: '123456',
      address: 'Test address',
      city: 'Dhaka',
      district: 'Dhaka',
    },
    items: [
      {
        productId: 'test-product',
        variantId: 'test-variant',
        quantity: 1,
        name: 'Test product',
        price: 100,
      },
    ],
    subtotal: 100,
    delivery: 60,
    discount: 0,
    total: 160,
    paymentMethod: 'Cash on Delivery',
  }

  it('POST /api/v1/storefront/orders — requires an idempotency key', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/storefront/orders')
      .query({ storeId: 'splaro' })
      .send(checkoutPayload)
      .expect(400)

    expect(res.body.message).toMatch(/idempotency key/i)
  })

  it('POST /api/v1/storefront/orders — guest digital payment fails closed', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/storefront/orders')
      .query({ storeId: 'splaro' })
      .set('Idempotency-Key', 'guest-digital-test-0001')
      .send({ ...checkoutPayload, paymentMethod: 'bKash' })
      .expect(401)

    expect(res.body.message).toMatch(/sign in/i)
  })

  it('POST /api/v1/storefront/orders — guest COD validates BD phone', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/storefront/orders')
      .query({ storeId: 'splaro' })
      .set('Idempotency-Key', 'guest-cod-phone-test-0001')
      .send(checkoutPayload)
      .expect(400)

    expect(res.body.message).toMatch(/bangladeshi mobile/i)
  })

  it('GET /api/v1/webhooks/steadfast — readiness probe (no auth)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/webhooks/steadfast').expect(200)

    expect(res.body.ok).toBe(true)
    expect(res.body.service).toBe('steadfast-webhook')
    expect(res.body.accept).toBe('POST')
  })

  it('GET /api/v1/courier/steadfast-webhook — legacy alias probe', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/courier/steadfast-webhook').expect(200)

    expect(res.body.ok).toBe(true)
    expect(res.body.legacyAliasUrl).toContain('/courier/steadfast-webhook')
  })

  it('POST /api/v1/courier/steadfast-webhook — rejects missing Bearer', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/courier/steadfast-webhook')
      .send({ notification_type: 'delivery_status', delivery_status: 'delivered' })
      .expect(401)
  })
})
