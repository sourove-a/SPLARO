import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { fireAndForget } from '../../common/fire-and-forget'
import { Prisma } from '@prisma/client'
import { resolveCustomerFacingSiteUrl, resolvePublicSiteUrl } from '@splaro/config'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { bdPhoneLookupVariants, isValidBdMobile, normalizeBdPhone } from '../../common/bd-phone.util'
import { isDhakaDistrict } from '../../common/delivery-charge.util'
import { PrismaService } from '../../common/prisma.service'
import { RedisService } from '../../common/redis.service'
import { EmailService } from '../email/email.service'
import {
  generateEmailVerificationHTML,
  generateEmailVerificationText,
} from '../email/email-verification.template'
import {
  generatePasswordResetEmailHTML,
  generatePasswordResetEmailText,
} from '../email/password-reset-email.template'
import { CustomersService } from '../customers/customers.service'
import { createCustomerWithCode } from '../../common/customer-code.util'
import { GoogleIdTokenService } from './google-id-token.service'
import { StorefrontOtpService, isStorefrontPhoneOtpEnabled } from './storefront-otp.service'

const SCRYPT_KEYLEN = 64
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30
const MAX_ACTIVE_SESSIONS = 8
const LOGIN_FAIL_KEY_PREFIX = 'splaro:storefront:login:fail:'
const LOGIN_FAIL_TTL_SEC = 15 * 60
const MAX_LOGIN_FAILS = 8
const EMAIL_VERIFY_TTL_SEC = 2 * 60 * 60
const EMAIL_VERIFY_COOLDOWN_SEC = 60
/** Storefront password-reset link lifetime (raw token emailed; only SHA-256 stored). */
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000
const PASSWORD_RESET_TOKEN_MIN_LEN = 32
const PASSWORD_RESET_COOLDOWN_SEC = 90

const memoryLoginFails = new Map<string, { count: number; expiresAt: number }>()
const memoryPasswordResetCooldown = new Map<string, number>()

interface EmailVerificationPayload {
  userId: string
  email: string
  storeId: string
  expiresAt: number
}

const memoryEmailVerification = new Map<string, EmailVerificationPayload>()
const memoryEmailVerifyCooldown = new Map<string, number>()

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function verifyPassword(password: string, passwordHash: string): boolean {
  const [salt, storedHash] = passwordHash.split(':')
  if (!salt || !storedHash) return false
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex')
  const stored = Buffer.from(storedHash, 'hex')
  const computed = Buffer.from(hash, 'hex')
  if (stored.length !== computed.length) return false
  return timingSafeEqual(stored, computed)
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex')
  return `${salt}:${hash}`
}

function assertStrongPassword(password: string) {
  if (!password || password.length < 8) {
    throw new BadRequestException('Password must be at least 8 characters')
  }
  if (password.length > 128) {
    throw new BadRequestException('Password is too long')
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new BadRequestException('Password must include at least one letter and one number')
  }
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

function shouldUseGoogleAvatar(currentAvatar?: string | null): boolean {
  if (!currentAvatar?.trim()) return true
  try {
    return new URL(currentAvatar).hostname.endsWith('.googleusercontent.com')
  } catch {
    return false
  }
}

export interface StorefrontAuthUser {
  id: string
  name: string
  email: string
  phone: string
  customerId?: string
  avatar?: string | null
  phoneVerified?: boolean
  emailVerified: boolean
  loyaltyTier?: string
  needsPhone?: boolean
}

/**
 * How an email or phone number gets into SPLARO:
 * - `new` — nobody has it yet
 * - `password` / `google` — the account's way in
 * - `no-password` — known from an order, has an email we can send a link to
 * - `phone-only` — known from an order, with no email on file
 */
export type StorefrontAccountKind = 'new' | 'password' | 'google' | 'no-password' | 'phone-only'

@Injectable()
export class StorefrontAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomersService,
    private readonly email: EmailService,
    private readonly googleIdToken: GoogleIdTokenService,
    private readonly otp: StorefrontOtpService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Decides which screen sign-in shows next. Answers only how the account signs
   * in, never whose it is — signup and password reset already say that much.
   */
  async lookupAccount(identifierRaw: string): Promise<{ account: StorefrontAccountKind }> {
    const identifier = identifierRaw?.trim() ?? ''
    const isEmail = identifier.includes('@')
    if (!identifier || (!isEmail && !isValidBdMobile(identifier))) {
      throw new BadRequestException('Enter a valid email or Bangladesh mobile number (01XXXXXXXXX)')
    }

    const user = await this.prisma.user.findFirst({
      where: isEmail
        ? { email: normalizeEmail(identifier) }
        : { phone: { in: bdPhoneLookupVariants(identifier) } },
      select: {
        email: true,
        passwordHash: true,
        googleId: true,
        authProvider: true,
        isActive: true,
      },
    })

    if (!user) return { account: 'new' }
    // A disabled account gets the ordinary password screen, which turns it away.
    if (user.passwordHash || !user.isActive) return { account: 'password' }
    if (user.googleId || user.authProvider === 'google') return { account: 'google' }
    return { account: user.email?.trim() ? 'no-password' : 'phone-only' }
  }

  async signup(
    storeId: string,
    input: { name: string; email: string; phone?: string; password: string },
  ) {
    const name = input.name?.trim()
    const email = normalizeEmail(input.email ?? '')
    const phone = normalizeBdPhone(input.phone ?? '')
    const password = input.password

    if (!name || !email || !password) {
      throw new BadRequestException('Name, email, and password are required')
    }
    if (input.phone?.trim() && !isValidBdMobile(phone)) {
      throw new BadRequestException('Enter a valid Bangladesh mobile number (01XXXXXXXXX)')
    }
    assertStrongPassword(password)

    const passwordHash = hashPassword(password)

    // Signed up by email: hand back a session that still owes us a phone number.
    if (!phone) {
      const created = await this.customers.registerWithoutPhone({ name, email, passwordHash })
      const session = await this.createSession(created.id)
      this.sendWelcomeVerification(storeId, session.sessionToken)
      return {
        sessionToken: session.sessionToken,
        expiresAt: session.expiresAt.toISOString(),
        user: this.toAuthUser(created),
      }
    }

    const customer = await this.customers.registerFromSignup(storeId, {
      name,
      email,
      phone,
      passwordHash,
      source: 'Website signup',
      rejectIfExists: true,
    })

    const user = await this.prisma.user.findUnique({
      where: { id: customer.userId },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        avatar: true,
        phoneVerified: true,
        emailVerified: true,
      },
    })
    if (!user?.id || !customer.id) throw new BadRequestException('Signup failed')

    // Re-read after commit so session never attaches to a phantom user.
    const persisted = await this.prisma.user.findFirst({
      where: { id: user.id, email, phone, isActive: true },
      select: { id: true },
    })
    if (!persisted) throw new BadRequestException('Signup failed — account was not saved')

    const session = await this.createSession(user.id)
    this.sendWelcomeVerification(storeId, session.sessionToken)
    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt.toISOString(),
      user: this.toAuthUser(user, customer.id, customer.loyaltyTier),
    }
  }

  /**
   * Email signups get a verification link straight away. Verifying is optional
   * (it only adds the badge), so this never blocks or fails the signup — a send
   * error is logged and the shopper can resend from their account.
   */
  private sendWelcomeVerification(storeId: string, sessionToken: string) {
    fireAndForget(this.sendEmailVerification(storeId, sessionToken), 'signup verification email')
  }

  async login(storeId: string, input: { identifier: string; password: string }) {
    const identifier = input.identifier?.trim()
    const password = input.password
    if (!identifier || !password) {
      throw new BadRequestException('Email or phone and password are required')
    }

    const isEmail = identifier.includes('@')
    const loginKey = isEmail
      ? `email:${normalizeEmail(identifier)}`
      : `phone:${normalizeBdPhone(identifier)}`
    await this.assertLoginNotLocked(loginKey)

    const phoneVariants = isEmail ? [] : bdPhoneLookupVariants(identifier)
    const user = await this.prisma.user.findFirst({
      where: isEmail
        ? { email: normalizeEmail(identifier) }
        : { phone: { in: phoneVariants } },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        passwordHash: true,
        googleId: true,
        authProvider: true,
        isActive: true,
        avatar: true,
        phoneVerified: true,
        emailVerified: true,
        customer: { select: { id: true, storeId: true, loyaltyTier: true } },
      },
    })

    if (!user || !user.isActive) {
      await this.recordLoginFailure(loginKey)
      throw new UnauthorizedException('Invalid email or password')
    }

    const googleOnly =
      !user.passwordHash &&
      (Boolean(user.googleId) || user.authProvider === 'google')
    if (googleOnly) {
      // Not a password guess — don't burn lockout budget; guide to Google.
      throw new UnauthorizedException(
        'This account uses Google sign-in. Continue with Google instead of a password.',
      )
    }

    if (!user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      await this.recordLoginFailure(loginKey)
      throw new UnauthorizedException('Invalid email or password')
    }

    await this.clearLoginFailures(loginKey)

    // Repair legacy 880… phones so future logins always hit 01… form.
    const canonicalPhone = user.phone ? normalizeBdPhone(user.phone) : ''
    if (canonicalPhone && isValidBdMobile(canonicalPhone) && user.phone !== canonicalPhone) {
      try {
        await this.prisma.$transaction([
          this.prisma.user.update({ where: { id: user.id }, data: { phone: canonicalPhone } }),
          ...(user.customer?.id
            ? [
                this.prisma.customer.update({
                  where: { id: user.customer.id },
                  data: { phone: canonicalPhone },
                }),
              ]
            : []),
        ])
      } catch {
        // Unique clash with another account — leave legacy form; login still succeeds.
      }
    }

    const session = await this.createSession(user.id)
    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt.toISOString(),
      user: this.toAuthUser(
        { ...user, phone: canonicalPhone || user.phone },
        user.customer?.storeId === storeId ? user.customer.id : undefined,
        user.customer?.loyaltyTier,
      ),
    }
  }

  async validateSession(sessionToken: string): Promise<StorefrontAuthUser | null> {
    if (!sessionToken?.trim()) return null

    const session = await this.prisma.deviceSession.findFirst({
      where: {
        sessionToken,
        isRevoked: false,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            firstName: true,
            lastName: true,
            isActive: true,
            avatar: true,
            phoneVerified: true,
            emailVerified: true,
            customer: { select: { id: true, loyaltyTier: true } },
          },
        },
      },
    })

    if (!session?.user?.isActive) return null

    fireAndForget(
      this.prisma.deviceSession.update({
        where: { id: session.id },
        data: { lastActive: new Date() },
      }),
      'auth.deviceSession.lastActive',
    )

    return this.toAuthUser(session.user, session.user.customer?.id, session.user.customer?.loyaltyTier)
  }

  async googleSignIn(storeId: string, credential: string) {
    if (!this.googleIdToken.isConfigured()) {
      throw new ServiceUnavailableException('Google sign-in is not configured')
    }

    const googleUser = await this.googleIdToken.verify(credential)

    // An unverified Google email must never match an existing SPLARO account:
    // matching on it would hand over any password account with the same address.
    if (!googleUser.emailVerified) {
      throw new UnauthorizedException(
        'Your Google account email is not verified. Verify it with Google, then try again.',
      )
    }

    let isNewUser = false
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleId: googleUser.googleId }, { email: googleUser.email }],
      },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        phone: true,
        firstName: true,
        lastName: true,
        avatar: true,
        phoneVerified: true,
        googleId: true,
        authProvider: true,
        isActive: true,
        customer: { select: { id: true, storeId: true, loyaltyTier: true } },
      },
    })

    if (user && !user.isActive) {
      throw new UnauthorizedException('Account is disabled')
    }

    if (!user) {
      try {
        user = await this.prisma.user.create({
          data: {
            googleId: googleUser.googleId,
            authProvider: 'google',
            email: googleUser.email,
            emailVerified: googleUser.emailVerified,
            firstName: googleUser.firstName,
            lastName: googleUser.lastName,
            ...(googleUser.picture ? { avatar: googleUser.picture } : {}),
            role: 'CUSTOMER',
            isActive: true,
            lastLoginAt: new Date(),
          },
          select: {
            id: true,
            email: true,
            emailVerified: true,
            phone: true,
            firstName: true,
            lastName: true,
            avatar: true,
            phoneVerified: true,
            googleId: true,
            authProvider: true,
            isActive: true,
            customer: { select: { id: true, storeId: true, loyaltyTier: true } },
          },
        })
        isNewUser = true
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          user = await this.prisma.user.findFirst({
            where: {
              OR: [{ googleId: googleUser.googleId }, { email: googleUser.email }],
            },
            select: {
              id: true,
              email: true,
              emailVerified: true,
              phone: true,
              firstName: true,
              lastName: true,
              avatar: true,
              phoneVerified: true,
              googleId: true,
              authProvider: true,
              isActive: true,
              customer: { select: { id: true, storeId: true, loyaltyTier: true } },
            },
          })
        }
        if (!user) throw err
      }
    } else {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: user.googleId ?? googleUser.googleId,
          // Keep password accounts as password even after linking Google.
          authProvider:
            user.authProvider === 'password' ? 'password' : user.authProvider ?? 'google',
          email: user.email ?? googleUser.email,
          emailVerified: user.emailVerified || googleUser.emailVerified,
          firstName: googleUser.firstName,
          lastName: googleUser.lastName,
          lastLoginAt: new Date(),
          ...(googleUser.picture && shouldUseGoogleAvatar(user.avatar)
            ? { avatar: googleUser.picture }
            : {}),
        },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          phone: true,
          firstName: true,
          lastName: true,
          avatar: true,
          phoneVerified: true,
          googleId: true,
          authProvider: true,
          isActive: true,
          customer: { select: { id: true, storeId: true, loyaltyTier: true } },
        },
      })
    }

    const customerId =
      user.customer?.storeId === storeId ? user.customer.id : user.customer?.id
    const needsPhone = this.userNeedsPhone(user.phone, user.customer?.id)
    const session = await this.createSession(user.id)

    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt.toISOString(),
      needsPhone,
      /** True only when this request created the User row — not returning logins. */
      isNewUser,
      user: this.toAuthUser(
        user,
        customerId,
        user.customer?.loyaltyTier,
        needsPhone,
      ),
    }
  }

  async completePhone(
    storeId: string,
    sessionToken: string,
    input: { phone: string; code?: string },
  ) {
    const current = await this.validateSession(sessionToken)
    if (!current) throw new UnauthorizedException('Session expired')

    if (!current.needsPhone) {
      // Double submit / retry after a slow first request: the account is already
      // complete, so echo it back instead of failing a finished signup.
      if (normalizeBdPhone(input.phone ?? '') === normalizeBdPhone(current.phone ?? '')) {
        return { isNewCustomer: false, source: null, user: current }
      }
      throw new BadRequestException(
        'A phone number is already saved on your account. Change it from your profile.',
      )
    }

    if (isStorefrontPhoneOtpEnabled()) {
      if (!input.code?.trim()) {
        throw new BadRequestException('Enter the verification code sent to your phone')
      }
      await this.otp.assertValidOtp(storeId, input.phone, input.code)
    }

    const { customer, created, source } = await this.customers.completeGoogleSignup(
      storeId,
      current.id,
      {
        phone: input.phone,
        phoneVerified: isStorefrontPhoneOtpEnabled(),
      },
    )

    const user = await this.prisma.user.findUnique({
      where: { id: current.id },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        avatar: true,
        phoneVerified: true,
        emailVerified: true,
      },
    })
    if (!user) throw new UnauthorizedException('Session expired')

    return {
      /** True only when Customer row was created — not phone/profile updates. */
      isNewCustomer: created,
      source,
      user: this.toAuthUser(user, customer.id, customer.loyaltyTier, false),
    }
  }

  /**
   * Resolve the customer id for a signed-in user, creating the Customer record
   * on demand (legacy/seeded users can have a User row without a Customer row).
   */
  async ensureCustomerId(user: StorefrontAuthUser, storeId: string): Promise<string> {
    if (user.customerId) return user.customerId

    const existing = await this.prisma.customer.findUnique({
      where: { userId: user.id },
      select: { id: true },
    })
    if (existing) return existing.id

    // Incomplete Google signup — never invent a Customer with empty phone.
    if (user.needsPhone || !isValidBdMobile(user.phone ?? '')) {
      throw new BadRequestException('Complete your phone number before continuing')
    }

    const parts = user.name.trim().split(/\s+/).filter(Boolean)
    const firstName = parts[0] ?? 'Customer'
    const lastName = parts.slice(1).join(' ') || firstName

    try {
      const customer = await createCustomerWithCode(this.prisma, {
        userId: user.id,
        storeId,
        firstName,
        lastName,
        email: user.email,
        phone: user.phone,
      })
      return customer.id
    } catch (err) {
      // Two parallel requests (e.g. wishlist toggle + review) can both pass
      // the findUnique check and race the create. On the unique-constraint
      // loss, return the winner's row instead of failing the request.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await this.prisma.customer.findUnique({
          where: { userId: user.id },
          select: { id: true },
        })
        if (winner) return winner.id
      }
      throw err
    }
  }

  async updateProfile(
    sessionToken: string,
    input: { name?: string; avatar?: string | null },
  ): Promise<StorefrontAuthUser> {
    const current = await this.validateSession(sessionToken)
    if (!current) throw new UnauthorizedException('Session expired')

    const name = input.name?.trim()
    const parts = name ? name.split(/\s+/).filter(Boolean) : []
    const firstName = parts[0]
    const lastName = parts.slice(1).join(' ')

    await this.prisma.user.update({
      where: { id: current.id },
      data: {
        ...(firstName ? { firstName, lastName: lastName || '' } : {}),
        ...(input.avatar !== undefined ? { avatar: input.avatar || null } : {}),
      },
    })

    const refreshed = await this.validateSession(sessionToken)
    if (!refreshed) throw new UnauthorizedException('Session expired')
    return refreshed
  }

  async sendEmailVerification(
    storeId: string,
    sessionToken: string,
  ): Promise<{ success: true; message: string; expiresIn: number }> {
    const current = await this.validateSession(sessionToken)
    if (!current) throw new UnauthorizedException('Session expired')
    if (current.emailVerified) {
      return { success: true, message: 'Email is already verified', expiresIn: 0 }
    }
    if (!current.email) throw new BadRequestException('Add an email address first')

    const cooldownKey = this.emailVerificationCooldownKey(current.id)
    const cooldownUntil = await this.getEmailVerifyCooldown(cooldownKey)
    if (cooldownUntil > Date.now()) {
      throw new BadRequestException('Please wait before requesting another verification email')
    }

    const rawToken = randomBytes(32).toString('hex')
    const tokenHash = createHash('sha256').update(rawToken).digest('hex')
    const tokenKey = this.emailVerificationTokenKey(tokenHash)
    const payload: EmailVerificationPayload = {
      userId: current.id,
      email: current.email,
      storeId,
      expiresAt: Date.now() + EMAIL_VERIFY_TTL_SEC * 1000,
    }
    await this.storeEmailVerification(tokenKey, payload)
    await this.setEmailVerifyCooldown(cooldownKey, Date.now() + EMAIL_VERIFY_COOLDOWN_SEC * 1000)

    const siteUrl = resolveCustomerFacingSiteUrl()
    // Local/dev: allow localhost link so the button works on :3000.
    const verifyBase =
      process.env.NODE_ENV === 'production'
        ? siteUrl
        : process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
          process.env.SITE_URL?.trim() ||
          'http://127.0.0.1:3000'
    const verifyUrl = `${verifyBase.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(rawToken)}`

    const sent = await this.email.sendForStore({
      storeId,
      to: current.email,
      subject: 'Verify your SPLARO email',
      html: generateEmailVerificationHTML({
        firstName: current.name.split(/\s+/)[0] ?? 'there',
        verifyUrl,
        siteUrl,
        expiresInMinutes: EMAIL_VERIFY_TTL_SEC / 60,
      }),
      text: generateEmailVerificationText({
        firstName: current.name.split(/\s+/)[0] ?? 'there',
        verifyUrl,
        expiresInMinutes: EMAIL_VERIFY_TTL_SEC / 60,
      }),
      transactional: true,
    })

    if (!sent) {
      await this.deleteEmailVerification(tokenKey)
      throw new ServiceUnavailableException('Could not send verification email. Please try again shortly.')
    }

    return {
      success: true,
      message: `Verification link sent to ${current.email} — open the email and tap Verify`,
      expiresIn: EMAIL_VERIFY_TTL_SEC,
    }
  }

  async confirmEmailByToken(
    tokenRaw: string,
  ): Promise<{ success: true; email: string }> {
    const token = tokenRaw?.trim()
    if (!token || token.length < 16) {
      throw new BadRequestException('Invalid or expired verification link')
    }

    const tokenHash = createHash('sha256').update(token).digest('hex')
    const tokenKey = this.emailVerificationTokenKey(tokenHash)
    const payload = await this.getEmailVerification(tokenKey)
    if (!payload || payload.expiresAt <= Date.now()) {
      await this.deleteEmailVerification(tokenKey)
      throw new BadRequestException('Invalid or expired verification link')
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.userId, email: payload.email, isActive: true },
      select: { id: true, email: true, emailVerified: true },
    })
    if (!user?.email) {
      await this.deleteEmailVerification(tokenKey)
      throw new BadRequestException('Invalid or expired verification link')
    }

    if (!user.emailVerified) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: true, verifyToken: null },
      })
    }
    await this.deleteEmailVerification(tokenKey)

    return { success: true, email: user.email }
  }

  /** @deprecated Code entry removed — use confirmEmailByToken / magic link. */
  async verifyEmail(
    storeId: string,
    sessionToken: string,
    _codeRaw: string,
  ): Promise<{ success: true; user: StorefrontAuthUser }> {
    const current = await this.validateSession(sessionToken)
    if (!current) throw new UnauthorizedException('Session expired')
    if (current.emailVerified) return { success: true, user: current }
    throw new BadRequestException(
      'Open the verification link from your email — codes are no longer used',
    )
  }

  async getDefaultAddress(customerId: string) {
    return this.prisma.address.findFirst({
      where: { customerId, isDefault: true },
      orderBy: { updatedAt: 'desc' },
    })
  }

  async saveDefaultAddress(
    customerId: string,
    user: StorefrontAuthUser,
    input: { address: string; district: string; thana: string },
  ) {
    const street = input.address.trim()
    const district = input.district.trim()
    const thana = input.thana.trim()
    if (!street || !district || !thana) {
      throw new BadRequestException('Complete delivery address, district, and thana are required')
    }

    const parts = user.name.trim().split(/\s+/).filter(Boolean)
    const firstName = parts[0] ?? 'Customer'
    const lastName = parts.slice(1).join(' ') || firstName
    const isInsideDhaka = isDhakaDistrict(district)

    const data = {
      label: 'Default',
      firstName,
      lastName,
      phone: user.phone,
      addressLine1: street,
      city: thana,
      district,
      division: district,
      isDefault: true,
      isInsideDhaka,
    }

    const existing = await this.getDefaultAddress(customerId)

    await this.prisma.address.updateMany({
      where: { customerId, ...(existing ? { id: { not: existing.id } } : {}) },
      data: { isDefault: false },
    })

    if (existing) {
      return this.prisma.address.update({
        where: { id: existing.id },
        data,
      })
    }

    return this.prisma.address.create({
      data: { ...data, customerId },
    })
  }

  async logout(sessionToken: string): Promise<void> {
    if (!sessionToken?.trim()) return
    await this.prisma.deviceSession.updateMany({
      where: { sessionToken, isRevoked: false },
      data: { isRevoked: true },
    })
  }

  /**
   * Accepts an email or a BD phone number. Shoppers remember the number they
   * order with — we look up that account and email the reset link to the
   * address already on file (no extra email typing, no SMS).
   */
  async forgotPassword(
    storeId: string,
    identifierRaw: string,
  ): Promise<{ success: true; message: string; devToken?: string }> {
    const identifier = identifierRaw?.trim() ?? ''
    if (!identifier) throw new BadRequestException('Email or phone number is required')

    const isEmail = identifier.includes('@')
    if (!isEmail && !isValidBdMobile(identifier)) {
      throw new BadRequestException('Enter a valid Bangladesh mobile number (01XXXXXXXXX) or email')
    }

    const user = await this.prisma.user.findFirst({
      where: isEmail
        ? { email: normalizeEmail(identifier), isActive: true }
        : { phone: { in: bdPhoneLookupVariants(identifier) }, isActive: true },
      select: { id: true, email: true, firstName: true },
    })

    if (!user) {
      throw new NotFoundException(
        isEmail
          ? 'No account found with this email'
          : 'No account found with this phone number',
      )
    }

    if (!user.email?.trim()) {
      throw new BadRequestException(
        'This account has no email on file. Contact Customer Care to reset your password.',
      )
    }

    const cooldownKey = this.passwordResetCooldownKey(
      isEmail ? `email:${normalizeEmail(identifier)}` : `phone:${normalizeBdPhone(identifier)}`,
    )
    const cooldownUntil = await this.getPasswordResetCooldown(cooldownKey)
    if (cooldownUntil > Date.now()) {
      throw new BadRequestException(
        'Please wait a minute before requesting another reset link.',
      )
    }

    const rawToken = randomBytes(32).toString('hex')
    const resetTokenExp = new Date(Date.now() + PASSWORD_RESET_TTL_MS)
    const tokenHash = sha256(rawToken)

    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetToken: tokenHash, resetTokenExp },
    })

    const siteUrl = resolvePublicSiteUrl()
    const resetUrl = `${siteUrl}/reset-password?token=${encodeURIComponent(rawToken)}`

    const sent = await this.email.sendForStore({
      storeId,
      to: user.email,
      subject: 'Reset your SPLARO password',
      html: generatePasswordResetEmailHTML({
        firstName: user.firstName,
        resetUrl,
        storeName: 'SPLARO',
        siteUrl,
      }),
      text: generatePasswordResetEmailText({ firstName: user.firstName, resetUrl }),
      transactional: true,
    })

    if (!sent) {
      // Don't leave a live token that was never delivered.
      await this.prisma.user.update({
        where: { id: user.id },
        data: { resetToken: null, resetTokenExp: null },
      })
      throw new ServiceUnavailableException(
        'Could not send reset email right now. Please try again shortly.',
      )
    }

    await this.setPasswordResetCooldown(
      cooldownKey,
      Date.now() + PASSWORD_RESET_COOLDOWN_SEC * 1000,
    )

    return {
      success: true,
      message: isEmail
        ? 'Reset link sent — check your email inbox'
        : 'Reset link sent to the email linked to this phone number',
      ...(process.env.NODE_ENV !== 'production' ? { devToken: rawToken } : {}),
    }
  }

  async resetPassword(
    tokenRaw: string,
    password: string,
  ): Promise<{
    success: true
    message: string
    sessionToken: string
    expiresAt: string
    user: StorefrontAuthUser
  }> {
    const token = tokenRaw?.trim()
    if (!token || token.length < PASSWORD_RESET_TOKEN_MIN_LEN) {
      throw new BadRequestException(
        'This reset link is invalid or was replaced. Request a new link from Forgot password.',
      )
    }
    assertStrongPassword(password)

    const tokenHash = sha256(token)
    // Prefer hashed token; also accept legacy plaintext rows during rollout.
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ resetToken: tokenHash }, { resetToken: token }],
        resetTokenExp: { gt: new Date() },
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        avatar: true,
        phoneVerified: true,
        emailVerified: true,
        resetToken: true,
        customer: { select: { id: true, loyaltyTier: true } },
      },
    })

    if (!user) {
      throw new BadRequestException(
        'This reset link is invalid or was replaced. Request a new link from Forgot password.',
      )
    }

    const storedToken = user.resetToken
    // Consume token atomically so a double-submit cannot mint two sessions.
    const consumed = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        resetToken: storedToken ?? tokenHash,
        resetTokenExp: { gt: new Date() },
      },
      data: {
        passwordHash: hashPassword(password),
        authProvider: 'password',
        resetToken: null,
        resetTokenExp: null,
      },
    })
    if (consumed.count !== 1) {
      throw new BadRequestException(
        'This reset link is invalid or was replaced. Request a new link from Forgot password.',
      )
    }

    await this.prisma.deviceSession.updateMany({
      where: { userId: user.id, isRevoked: false },
      data: { isRevoked: true },
    })

    // Fresh session after revoke-all so the shopper is signed in immediately.
    const session = await this.createSession(user.id)
    return {
      success: true,
      message: 'Password updated',
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt.toISOString(),
      user: this.toAuthUser(user, user.customer?.id, user.customer?.loyaltyTier),
    }
  }

  async sessionPhone(sessionToken: string): Promise<string | null> {
    const user = await this.validateSession(sessionToken)
    if (!user?.phone) return null
    return normalizeBdPhone(user.phone)
  }

  private async createSession(userId: string) {
    const sessionToken = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS)
    const now = new Date()

    return this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { lastLoginAt: now },
      })

      // Drop expired sessions + keep only the newest active ones.
      await tx.deviceSession.updateMany({
        where: {
          userId,
          isRevoked: false,
          expiresAt: { lte: now },
        },
        data: { isRevoked: true },
      })

      const active = await tx.deviceSession.findMany({
        where: { userId, isRevoked: false, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
        take: MAX_ACTIVE_SESSIONS + 20,
      })
      if (active.length >= MAX_ACTIVE_SESSIONS) {
        const revokeIds = active.slice(MAX_ACTIVE_SESSIONS - 1).map((row) => row.id)
        if (revokeIds.length) {
          await tx.deviceSession.updateMany({
            where: { id: { in: revokeIds } },
            data: { isRevoked: true },
          })
        }
      }

      return tx.deviceSession.create({
        data: {
          userId,
          sessionToken,
          expiresAt,
          deviceType: 'web',
          browser: 'storefront',
        },
      })
    })
  }

  private loginFailRedisKey(loginKey: string) {
    return `${LOGIN_FAIL_KEY_PREFIX}${loginKey}`
  }

  private async assertLoginNotLocked(loginKey: string) {
    const redisCount = await this.redis.getCounter(this.loginFailRedisKey(loginKey))
    if (redisCount >= MAX_LOGIN_FAILS) {
      throw new UnauthorizedException('Too many failed login attempts. Try again in 15 minutes.')
    }
    const memory = memoryLoginFails.get(loginKey)
    if (memory && memory.expiresAt > Date.now() && memory.count >= MAX_LOGIN_FAILS) {
      throw new UnauthorizedException('Too many failed login attempts. Try again in 15 minutes.')
    }
  }

  private async recordLoginFailure(loginKey: string) {
    const redisCount = await this.redis.incrWithExpiry(
      this.loginFailRedisKey(loginKey),
      LOGIN_FAIL_TTL_SEC,
    )
    if (redisCount >= MAX_LOGIN_FAILS) {
      throw new UnauthorizedException('Too many failed login attempts. Try again in 15 minutes.')
    }

    const now = Date.now()
    const entry = memoryLoginFails.get(loginKey)
    if (!entry || entry.expiresAt <= now) {
      memoryLoginFails.set(loginKey, { count: 1, expiresAt: now + LOGIN_FAIL_TTL_SEC * 1000 })
      return
    }
    entry.count += 1
    if (entry.count >= MAX_LOGIN_FAILS) {
      throw new UnauthorizedException('Too many failed login attempts. Try again in 15 minutes.')
    }
  }

  private async clearLoginFailures(loginKey: string) {
    memoryLoginFails.delete(loginKey)
    await this.redis.del(this.loginFailRedisKey(loginKey))
  }

  private emailVerificationTokenKey(tokenHash: string) {
    return `splaro:email-verify-link:${tokenHash}`
  }

  private emailVerificationCooldownKey(userId: string) {
    return `splaro:email-verify-cooldown:${userId}`
  }

  private passwordResetCooldownKey(identityKey: string) {
    return `splaro:password-reset-cooldown:${identityKey}`
  }

  private async setPasswordResetCooldown(key: string, untilMs: number) {
    const ttlSec = Math.max(1, Math.ceil((untilMs - Date.now()) / 1000))
    await this.redis.setJson(key, { until: untilMs }, ttlSec)
    if (!this.redis.isReady) memoryPasswordResetCooldown.set(key, untilMs)
  }

  private async getPasswordResetCooldown(key: string): Promise<number> {
    const cached = await this.redis.getJson<{ until?: number }>(key)
    if (cached?.until) return cached.until
    const memory = memoryPasswordResetCooldown.get(key)
    if (!memory || memory <= Date.now()) {
      memoryPasswordResetCooldown.delete(key)
      return 0
    }
    return memory
  }

  private async storeEmailVerification(key: string, payload: EmailVerificationPayload) {
    await this.redis.setJson(key, payload, Math.max(1, Math.ceil((payload.expiresAt - Date.now()) / 1000)))
    if (!this.redis.isReady) {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException('Email verification is temporarily unavailable')
      }
      memoryEmailVerification.set(key, payload)
    }
  }

  private async getEmailVerification(key: string): Promise<EmailVerificationPayload | null> {
    const cached = await this.redis.getJson<EmailVerificationPayload>(key)
    if (cached) return cached
    const memory = memoryEmailVerification.get(key)
    if (!memory || memory.expiresAt <= Date.now()) {
      memoryEmailVerification.delete(key)
      return null
    }
    return memory
  }

  private async deleteEmailVerification(key: string) {
    await this.redis.del(key)
    memoryEmailVerification.delete(key)
  }

  private async setEmailVerifyCooldown(key: string, untilMs: number) {
    const ttlSec = Math.max(1, Math.ceil((untilMs - Date.now()) / 1000))
    await this.redis.setJson(key, { until: untilMs }, ttlSec)
    if (!this.redis.isReady) memoryEmailVerifyCooldown.set(key, untilMs)
  }

  private async getEmailVerifyCooldown(key: string): Promise<number> {
    const cached = await this.redis.getJson<{ until?: number }>(key)
    if (cached?.until) return cached.until
    const memory = memoryEmailVerifyCooldown.get(key)
    if (!memory || memory <= Date.now()) {
      memoryEmailVerifyCooldown.delete(key)
      return 0
    }
    return memory
  }

  private userNeedsPhone(phone: string | null | undefined, customerId?: string | null) {
    if (!isValidBdMobile(phone ?? '')) return true
    return !customerId
  }

  private toAuthUser(
    user: {
      id: string
      email: string | null
      phone: string | null
      firstName: string
      lastName: string
      avatar?: string | null
      phoneVerified?: boolean
      emailVerified?: boolean
    },
    customerId?: string,
    loyaltyTier?: string,
    needsPhone?: boolean,
  ): StorefrontAuthUser {
    const phonePending = needsPhone ?? this.userNeedsPhone(user.phone, customerId)
    return {
      id: user.id,
      name: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email ?? '',
      phone: user.phone ?? '',
      ...(customerId ? { customerId } : {}),
      ...(user.avatar ? { avatar: user.avatar } : {}),
      ...(user.phoneVerified ? { phoneVerified: true } : {}),
      emailVerified: Boolean(user.emailVerified),
      ...(loyaltyTier ? { loyaltyTier } : {}),
      ...(phonePending ? { needsPhone: true } : {}),
    }
  }
}
