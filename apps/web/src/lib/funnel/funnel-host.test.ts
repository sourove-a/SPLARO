import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isFunnelHost } from './funnel-host'

describe('isFunnelHost', () => {
  it('treats the main site as the main site, with or without a port', () => {
    for (const host of [
      'splaro.co',
      'www.splaro.co',
      'SPLARO.CO',
      'localhost',
      'localhost:3000',
      '127.0.0.1',
      '127.0.0.1:3000',
      '192.168.1.20:3000',
    ]) {
      assert.equal(isFunnelHost(host), false, host)
    }
  })

  it('treats funnel subdomains and custom domains as funnel hosts', () => {
    for (const host of ['lifestyle.splaro.co', 'ls.splaro.co', 'drop.example.com:443', 'ls.localhost:3000']) {
      assert.equal(isFunnelHost(host), true, host)
    }
  })

  it('is not a funnel host when there is no host', () => {
    assert.equal(isFunnelHost(''), false)
  })
})
