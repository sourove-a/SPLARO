import { generateOrderCode, randomOrderCodeNumber } from './order-code.util'

/** A transaction double: `taken` codes belong to existing orders, `reserved` to the CodeSequence table. */
function fakeTx(taken: string[] = [], reserved: string[] = []) {
  const reservedKeys = new Set(reserved.map((code) => `order:code:${code}`))
  return {
    order: {
      findFirst: jest.fn(async ({ where }: { where: { invoiceNumber: string } }) =>
        taken.includes(where.invoiceNumber) ? { id: 'existing' } : null,
      ),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...params: unknown[]) => {
      const sql = strings.join(' ')
      if (!sql.includes('INSERT INTO "CodeSequence"')) return []
      const key = String(params[0])
      if (reservedKeys.has(key)) return []
      reservedKeys.add(key)
      return [{ key }]
    }),
    reservedKeys,
  }
}

/** Hands out the given numbers in order, one per call. */
function sequence(...numbers: number[]) {
  let i = 0
  return jest.fn((_digits: number) => numbers[Math.min(i++, numbers.length - 1)] as number)
}

describe('randomOrderCodeNumber', () => {
  it('always has exactly four digits', () => {
    for (let i = 0; i < 2000; i++) {
      const n = randomOrderCodeNumber(4)
      expect(n).toBeGreaterThanOrEqual(1000)
      expect(n).toBeLessThanOrEqual(9999)
    }
  })
})

describe('generateOrderCode', () => {
  it('returns SPL- and four digits', async () => {
    const tx = fakeTx()
    await expect(generateOrderCode(tx as never, 'store-1')).resolves.toMatch(/^SPL-\d{4}$/)
  })

  it('reserves the code so nobody else gets it', async () => {
    const tx = fakeTx()
    const code = await generateOrderCode(tx as never, 'store-1', sequence(4827))
    expect(code).toBe('SPL-4827')
    expect(tx.reservedKeys.has('order:code:SPL-4827')).toBe(true)
  })

  it('skips a code an existing order already shows', async () => {
    const tx = fakeTx(['SPL-1043'])
    await expect(generateOrderCode(tx as never, 'store-1', sequence(1043, 5120))).resolves.toBe('SPL-5120')
  })

  it('skips a code already reserved, even if its order was deleted', async () => {
    const tx = fakeTx([], ['SPL-7001'])
    await expect(generateOrderCode(tx as never, 'store-1', sequence(7001, 7002))).resolves.toBe('SPL-7002')
  })

  it('never hands the same code to two orders', async () => {
    const tx = fakeTx()
    const pick = sequence(3333, 3333, 4444)
    const first = await generateOrderCode(tx as never, 'store-1', pick)
    const second = await generateOrderCode(tx as never, 'store-1', pick)
    expect(first).toBe('SPL-3333')
    expect(second).toBe('SPL-4444')
  })

  it('grows to five digits when four-digit codes keep colliding', async () => {
    const tx = fakeTx(['SPL-1111'])
    const pick = jest.fn((digits: number) => (digits === 4 ? 1111 : 22222))
    await expect(generateOrderCode(tx as never, 'store-1', pick)).resolves.toBe('SPL-22222')
  })
})
