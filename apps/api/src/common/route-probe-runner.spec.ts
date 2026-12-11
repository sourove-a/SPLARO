import { readProbeFailureReason, runApiRouteProbes } from './route-probe-runner'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('readProbeFailureReason', () => {
  it('returns the Nest error message', async () => {
    const res = json(400, {
      statusCode: 400,
      message: 'Google token expired or revoked. Reconnect Google Workspace.',
      error: 'Bad Request',
    })
    await expect(readProbeFailureReason(res)).resolves.toBe(
      'Google token expired or revoked. Reconnect Google Workspace.',
    )
  })

  it('joins validation message arrays', async () => {
    await expect(readProbeFailureReason(json(400, { message: ['limit must be a number', 'range is invalid'] }))).resolves.toBe(
      'limit must be a number; range is invalid',
    )
  })

  it('drops generic Nest texts, non-JSON and empty bodies', async () => {
    await expect(readProbeFailureReason(json(500, { message: 'Internal server error' }))).resolves.toBe('')
    await expect(readProbeFailureReason(new Response('<html>502</html>', { status: 502 }))).resolves.toBe('')
    await expect(readProbeFailureReason(new Response('', { status: 404 }))).resolves.toBe('')
  })

  it('keeps the reason to one capped line', async () => {
    const reason = await readProbeFailureReason(json(400, { message: `line one\n\n${'x'.repeat(400)}` }))
    expect(reason).not.toContain('\n')
    expect(reason.length).toBe(160)
    expect(reason.endsWith('…')).toBe(true)
  })
})

describe('runApiRouteProbes message', () => {
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  it('adds the upstream reason to a failing probe and leaves healthy ones bare', async () => {
    global.fetch = jest.fn(async (url: string | URL | Request) =>
      String(url).includes('/bad')
        ? json(400, { message: 'Google token expired or revoked. Reconnect Google Workspace.' })
        : json(200, { ok: true }),
    ) as typeof fetch

    const [bad, good] = await runApiRouteProbes({
      base: 'http://127.0.0.1:4000/api/v1',
      probes: [
        { id: 'bad', name: 'Bad', group: 'SEO Center', path: '/bad?storeId=splaro' },
        { id: 'good', name: 'Good', group: 'SEO Center', path: '/good?storeId=splaro' },
      ],
    })

    expect(bad.status).toBe('degraded')
    expect(bad.message).toBe('HTTP 400 — Google token expired or revoked. Reconnect Google Workspace.')
    expect(good.status).toBe('healthy')
    expect(good.message).toBe('HTTP 200')
  })
})
