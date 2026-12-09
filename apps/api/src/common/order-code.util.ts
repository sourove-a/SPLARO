import { randomInt } from 'node:crypto'
import {
  formatSplOrderCode,
  isSplOrderCode,
  needsInvoiceCodeBackfill,
} from '@splaro/config'
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

function isUniqueViolation(error: unknown, field?: string): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false
  if ((error as { code: string }).code !== 'P2002') return false
  if (!field) return true
  const target = (error as { meta?: { target?: string[] } }).meta?.target
  return Array.isArray(target) && target.includes(field)
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** Order codes are SPL- plus four random digits (SPL-4827), owner 2026-12-09. */
const ORDER_CODE_DIGITS = 4
/** The widest code we will hand out before giving up (SPL-12345678). */
const ORDER_CODE_MAX_DIGITS = 8
/** Random picks tried at one width before moving to one digit more. */
const ORDER_CODE_TRIES_PER_WIDTH = 40

/** A random number with exactly `digits` digits — 4 → 1000…9999. */
export function randomOrderCodeNumber(digits: number): number {
  const min = 10 ** (digits - 1)
  return min + randomInt(9 * min)
}

/**
 * Claims `code` for one order, or says it is taken.
 *
 * Taken means an existing order already shows it (the older counted codes
 * SPL-1001… included) or a reservation row exists. The reservation is a
 * CodeSequence row keyed `order:code:SPL-4827`, inserted with ON CONFLICT DO
 * NOTHING, so two checkouts racing for the same number cannot both win, and a
 * number stays used after its order is hard-deleted. Inside the checkout
 * transaction, a rollback frees it again.
 */
async function reserveOrderCode(db: Db, code: string): Promise<boolean> {
  const existing = await db.order.findFirst({
    where: { invoiceNumber: code },
    select: { id: true },
  })
  if (existing) return false
  const key = `order:code:${code}`
  const rows = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "CodeSequence" ("key", "nextValue", "updatedAt")
    VALUES (${key}, 0, NOW())
    ON CONFLICT ("key") DO NOTHING
    RETURNING "key"
  `
  return rows.length > 0
}

/**
 * Next order code: SPL- and four random digits, so a customer sees where the
 * order came from without the number revealing how many orders the shop has.
 *
 * Call inside the same transaction as `order.create`. When the four-digit
 * space is nearly full, the code grows one digit rather than failing.
 * `pick` exists for tests.
 */
export async function generateOrderCode(
  db: Db,
  _storeId: string,
  pick: (digits: number) => number = randomOrderCodeNumber,
): Promise<string> {
  for (let digits = ORDER_CODE_DIGITS; digits <= ORDER_CODE_MAX_DIGITS; digits++) {
    for (let attempt = 0; attempt < ORDER_CODE_TRIES_PER_WIDTH; attempt++) {
      const code = formatSplOrderCode(pick(digits))
      if (await reserveOrderCode(db, code)) return code
    }
  }
  throw new Error('No free order code left')
}

/**
 * Highest DROP-#### across funnel orders
 */
async function findHighestDropNumber(db: Db): Promise<number> {
  try {
    const rows = await db.$queryRaw<Array<{ max: number | bigint | null }>>`
      SELECT MAX(
        CAST(NULLIF(regexp_replace("invoiceNumber", '[^0-9]', '', 'g'), '') AS INTEGER)
      ) AS max
      FROM "Order"
      WHERE "invoiceNumber" ILIKE 'DROP-%'
    `
    const max = asFiniteNumber(rows[0]?.max)
    if (max !== null) return max
  } catch {
    // Transaction edge
  }
  return 1000
}

/**
 * Next DROP-#### from a dedicated CodeSequence row (`order:funnel`).
 */
export async function generateFunnelOrderCode(db: Db, prefix = 'DROP'): Promise<string> {
  const highest = await findHighestDropNumber(db)
  const seed = BigInt(Math.max(1001, highest + 1))
  const key = 'order:funnel'

  await db.$executeRaw`
    INSERT INTO "CodeSequence" ("key", "nextValue", "updatedAt")
    VALUES (${key}, ${seed}, NOW())
    ON CONFLICT ("key") DO NOTHING
  `

  const rows = await db.$queryRaw<{ nextValue: bigint }[]>`
    UPDATE "CodeSequence"
    SET "nextValue" = GREATEST("nextValue", ${seed}) + 1, "updatedAt" = NOW()
    WHERE "key" = ${key}
    RETURNING "nextValue"
  `
  const after = rows[0]?.nextValue
  if (after === undefined) {
    throw new Error(`Order counter ${key} is missing`)
  }
  return `${prefix}-${Number(after - 1n)}`
}

async function withTx(db: Db, work: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  const client = db as PrismaClient
  if (typeof client.$transaction === 'function') {
    await client.$transaction(work)
    return
  }
  await work(db as Prisma.TransactionClient)
}

/** Assign SPL-#### to legacy orders that still expose raw ids or non-SPL codes. */
export async function backfillOrderInvoiceCodes(
  db: Db,
  storeId: string,
  limit = 25,
): Promise<number> {
  const rows = await db.order.findMany({
    where: { storeId },
    select: { id: true, invoiceNumber: true },
    orderBy: { createdAt: 'asc' },
    take: Math.max(limit * 4, 50),
  })

  let fixed = 0
  for (const row of rows) {
    if (fixed >= limit) break
    if (!needsInvoiceCodeBackfill(row.invoiceNumber, row.id)) continue

    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        await withTx(db, async (tx) => {
          const candidate = await generateOrderCode(tx, storeId)
          await tx.order.update({
            where: { id: row.id },
            data: { invoiceNumber: candidate },
          })
        })
        fixed++
        break
      } catch (error) {
        if (!isUniqueViolation(error, 'invoiceNumber')) throw error
      }
    }
  }

  return fixed
}

export { isSplOrderCode, needsInvoiceCodeBackfill }
