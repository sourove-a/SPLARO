import { ConflictException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { CustomersService } from './customers.service'

function buildService(existing: Record<string, unknown> | null = null) {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(existing),
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'user-new',
        email: data['email'],
        phone: null,
        firstName: data['firstName'],
        lastName: data['lastName'],
        avatar: null,
        phoneVerified: false,
        emailVerified: false,
      })),
    },
  }
  return { service: new CustomersService(prisma as never), prisma }
}

describe('CustomersService.registerWithoutPhone', () => {
  const input = { name: 'Shopper Example', email: ' Shopper@Example.com ', passwordHash: 'hash' }

  it('creates a password login with no phone and no Customer row yet', async () => {
    const { service, prisma } = buildService()

    const user = await service.registerWithoutPhone(input)

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          email: 'shopper@example.com',
          passwordHash: 'hash',
          firstName: 'Shopper',
          lastName: 'Example',
          role: 'CUSTOMER',
          isActive: true,
          authProvider: 'password',
        },
      }),
    )
    expect(user.phone).toBeNull()
  })

  it('points a Google account at Google instead of creating a second login', async () => {
    const { service, prisma } = buildService({
      googleId: 'g-1',
      authProvider: 'google',
      passwordHash: null,
    })

    await expect(service.registerWithoutPhone(input)).rejects.toThrow('Sign in with Google')
    expect(prisma.user.create).not.toHaveBeenCalled()
  })

  it('turns a lost race on the unique email into a sign-in hint', async () => {
    const { service, prisma } = buildService()
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    )

    await expect(service.registerWithoutPhone(input)).rejects.toBeInstanceOf(ConflictException)
  })
})
