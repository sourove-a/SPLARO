import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it } from 'node:test'
import {
  buildGoogleAuthorizeUrl,
  createGoogleOAuthFlow,
  parseGoogleOAuthFlow,
  serializeGoogleOAuthFlow,
} from './google-oauth-code'

describe('Google OAuth flow cookie', () => {
  it('round-trips state, verifier and return path', () => {
    const flow = createGoogleOAuthFlow('/checkout?step=2')
    assert.deepEqual(parseGoogleOAuthFlow(serializeGoogleOAuthFlow(flow)), flow)
    assert.ok(flow.verifier.length >= 43 && flow.verifier.length <= 128)
    assert.notEqual(createGoogleOAuthFlow(null).state, flow.state)
  })

  it('never carries an off-site return path', () => {
    assert.equal(createGoogleOAuthFlow('//evil.example').next, '/account')
    assert.equal(createGoogleOAuthFlow('https://evil.example').next, '/account')
    const forged = Buffer.from(
      JSON.stringify({ state: 's'.repeat(32), verifier: 'v'.repeat(64), next: '//evil.example' }),
    ).toString('base64url')
    assert.equal(parseGoogleOAuthFlow(forged)?.next, '/account')
  })

  it('rejects a missing, garbled or incomplete cookie', () => {
    assert.equal(parseGoogleOAuthFlow(undefined), null)
    assert.equal(parseGoogleOAuthFlow('not-base64-json'), null)
    const short = Buffer.from(JSON.stringify({ state: 'x', verifier: 'y' })).toString('base64url')
    assert.equal(parseGoogleOAuthFlow(short), null)
  })
})

describe('buildGoogleAuthorizeUrl', () => {
  const flow = createGoogleOAuthFlow('/account')
  const redirectUri = 'https://splaro.co/api/auth/google/callback'

  it('asks for a code with an S256 challenge of the stored verifier', () => {
    const url = new URL(buildGoogleAuthorizeUrl({ clientId: 'client-id', redirectUri, flow }))
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('redirect_uri'), redirectUri)
    assert.equal(url.searchParams.get('state'), flow.state)
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(
      url.searchParams.get('code_challenge'),
      createHash('sha256').update(flow.verifier).digest('base64url'),
    )
    assert.equal(url.searchParams.get('prompt'), 'select_account')
    assert.equal(url.searchParams.get('login_hint'), null)
  })

  it('pre-selects an email but ignores anything else as a hint', () => {
    const withEmail = new URL(
      buildGoogleAuthorizeUrl({ clientId: 'c', redirectUri, flow, loginHint: ' a@b.co ' }),
    )
    assert.equal(withEmail.searchParams.get('login_hint'), 'a@b.co')
    const withPhone = new URL(
      buildGoogleAuthorizeUrl({ clientId: 'c', redirectUri, flow, loginHint: '01712345678' }),
    )
    assert.equal(withPhone.searchParams.get('login_hint'), null)
  })
})
