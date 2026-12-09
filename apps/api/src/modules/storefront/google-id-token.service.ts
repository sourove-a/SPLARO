import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { OAuth2Client } from 'google-auth-library'

export interface GoogleIdTokenPayload {
  googleId: string
  email: string
  emailVerified: boolean
  firstName: string
  lastName: string
  picture?: string
}

/** The storefront's own callback route — the only redirect a code may be exchanged for. */
export function isStorefrontGoogleCallback(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.pathname === '/api/auth/google/callback' &&
      !url.search &&
      !url.hash
    )
  } catch {
    return false
  }
}

@Injectable()
export class GoogleIdTokenService {
  private readonly logger = new Logger(GoogleIdTokenService.name)
  private client: OAuth2Client | null = null

  private resolveClientId(): string {
    // Storefront GIS + Nest verify must share GOOGLE_OAUTH_CLIENT_ID.
    // Do not fall back to GOOGLE_CLIENT_ID (admin / Workspace) — audience mismatch → 401.
    return process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || ''
  }

  isConfigured(): boolean {
    return Boolean(this.resolveClientId())
  }

  private getClient(): OAuth2Client {
    const clientId = this.resolveClientId()
    if (!clientId) {
      throw new ServiceUnavailableException('Google sign-in is not configured')
    }
    if (!this.client) this.client = new OAuth2Client(clientId)
    return this.client
  }

  /**
   * Trade a one-time sign-in code for Google's ID token. The caller still has to
   * `verify` it. Only our own callback may be named as the redirect, and the PKCE
   * verifier ties the code to the browser that started the sign-in.
   */
  async exchangeCode(code: string, redirectUri: string, codeVerifier?: string): Promise<string> {
    const clientId = this.resolveClientId()
    const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || ''
    if (!clientId || !secret) {
      throw new ServiceUnavailableException('Google sign-in is not configured')
    }
    if (!isStorefrontGoogleCallback(redirectUri)) {
      throw new BadRequestException('Unknown Google sign-in redirect')
    }

    try {
      const { tokens } = await new OAuth2Client(clientId, secret, redirectUri).getToken({
        code,
        ...(codeVerifier ? { codeVerifier } : {}),
      })
      if (tokens.id_token) return tokens.id_token
      this.logger.warn('Google code exchange returned no id_token')
    } catch (err) {
      // Expired, replayed or mismatched code — one message covers all of them for
      // the shopper; the log keeps Google's reason (redirect_uri_mismatch, invalid_client…).
      const reason =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        (err instanceof Error ? err.message : 'unknown')
      this.logger.warn(`Google code exchange failed: ${reason}`)
    }
    throw new UnauthorizedException('Google sign-in could not be verified')
  }

  async verify(credential: string): Promise<GoogleIdTokenPayload> {
    const token = credential?.trim()
    if (!token) throw new UnauthorizedException('Google credential is required')
    const clientId = this.resolveClientId()

    try {
      const ticket = await this.getClient().verifyIdToken({
        idToken: token,
        audience: clientId,
      })
      const payload = ticket.getPayload()
      if (!payload?.sub || !payload.email) {
        throw new UnauthorizedException('Invalid Google sign-in')
      }

      const name = (payload.name ?? '').trim()
      const parts = name.split(/\s+/).filter(Boolean)
      const firstName = parts[0] ?? 'Customer'
      const lastName = parts.slice(1).join(' ') || firstName

      return {
        googleId: payload.sub,
        email: payload.email.trim().toLowerCase(),
        emailVerified: Boolean(payload.email_verified),
        firstName,
        lastName,
        ...(payload.picture ? { picture: payload.picture } : {}),
      }
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ServiceUnavailableException) {
        throw err
      }
      throw new UnauthorizedException('Google sign-in could not be verified')
    }
  }
}
