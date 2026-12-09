import {
  BadRequestException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'

const getToken = jest.fn()
const constructed: unknown[][] = []

jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation((...args: unknown[]) => {
    constructed.push(args)
    return { getToken, verifyIdToken: jest.fn() }
  }),
}))

import { GoogleIdTokenService, isStorefrontGoogleCallback } from './google-id-token.service'

const CALLBACK = 'https://splaro.co/api/auth/google/callback'
const VERIFIER = 'v'.repeat(64)

describe('isStorefrontGoogleCallback', () => {
  it('accepts our callback on any host the client registers', () => {
    expect(isStorefrontGoogleCallback(CALLBACK)).toBe(true)
    expect(isStorefrontGoogleCallback('http://127.0.0.1:3000/api/auth/google/callback')).toBe(true)
  })

  it('refuses other paths, schemes, queries and junk', () => {
    expect(isStorefrontGoogleCallback('https://splaro.co')).toBe(false)
    expect(isStorefrontGoogleCallback('https://splaro.co/api/auth/google/callback?x=1')).toBe(false)
    expect(isStorefrontGoogleCallback('https://splaro.co/api/auth/google/callback#x')).toBe(false)
    expect(isStorefrontGoogleCallback('javascript:alert(1)//api/auth/google/callback')).toBe(false)
    expect(isStorefrontGoogleCallback('not a url')).toBe(false)
  })
})

describe('GoogleIdTokenService.exchangeCode', () => {
  const env = { ...process.env }

  beforeEach(() => {
    getToken.mockReset()
    constructed.length = 0
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'client-id'
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'client-secret'
  })

  afterAll(() => {
    process.env = env
  })

  it('trades the code with the PKCE verifier and returns the ID token', async () => {
    getToken.mockResolvedValue({ tokens: { id_token: 'id-token' } })

    await expect(
      new GoogleIdTokenService().exchangeCode('auth-code', CALLBACK, VERIFIER),
    ).resolves.toBe('id-token')

    expect(constructed[0]).toEqual(['client-id', 'client-secret', CALLBACK])
    expect(getToken).toHaveBeenCalledWith({ code: 'auth-code', codeVerifier: VERIFIER })
  })

  it('is unavailable, not unauthorized, when the client secret is missing', async () => {
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET
    await expect(
      new GoogleIdTokenService().exchangeCode('auth-code', CALLBACK, VERIFIER),
    ).rejects.toBeInstanceOf(ServiceUnavailableException)
    expect(getToken).not.toHaveBeenCalled()
  })

  it('will not exchange a code for somebody else’s redirect', async () => {
    await expect(
      new GoogleIdTokenService().exchangeCode('auth-code', 'https://evil.example/cb', VERIFIER),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(getToken).not.toHaveBeenCalled()
  })

  it('answers one way for a rejected or replayed code', async () => {
    getToken.mockRejectedValue(Object.assign(new Error('bad'), { response: { data: { error: 'invalid_grant' } } }))
    await expect(
      new GoogleIdTokenService().exchangeCode('used-code', CALLBACK, VERIFIER),
    ).rejects.toBeInstanceOf(UnauthorizedException)
  })

  it('refuses a token response without an ID token', async () => {
    getToken.mockResolvedValue({ tokens: { access_token: 'only-access' } })
    await expect(
      new GoogleIdTokenService().exchangeCode('auth-code', CALLBACK, VERIFIER),
    ).rejects.toBeInstanceOf(UnauthorizedException)
  })
})
