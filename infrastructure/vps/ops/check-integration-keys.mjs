#!/usr/bin/env node
// Do the integration secrets saved in the database (courier, AI, payment…)
// decrypt with this server's ENCRYPTION_KEY / ENCRYPTION_KEY_PREVIOUS?
// Prints "<decrypted>/<total>" per provider and overall — never a value.
// Exit 1 when any secret fails to decrypt.
//
//   node infrastructure/vps/ops/check-integration-keys.mjs [envPath] [database]
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createDecipheriv, scryptSync } from 'node:crypto'

const envPath = process.argv[2] || '/var/www/splaro/.env'
const database = process.argv[3] || 'splaro_db'

const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => {
      const i = line.indexOf('=')
      return [line.slice(0, i), line.slice(i + 1).replace(/^["']|["']$/g, '')]
    }),
)
// Same derivation as the API's integration encryption service.
const keys = [env.ENCRYPTION_KEY, env.ENCRYPTION_KEY_PREVIOUS]
  .filter(Boolean)
  .map((k) => scryptSync(k, 'splaro-integration-v1', 32))

const sql = `select provider || chr(9) || m[1]
  from "IntegrationSetting" s,
       regexp_matches(row_to_json(s)::text, '(enc:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+)', 'g') m`
const rows = execFileSync('sudo', ['-u', 'postgres', 'psql', '-d', database, '-XAt', '-c', sql])
  .toString()
  .split('\n')
  .filter(Boolean)

const byProvider = {}
let ok = 0
for (const row of rows) {
  const [provider, payload] = row.split('\t')
  const [, iv, tag, data] = payload.split(':')
  const opened = keys.some((key) => {
    try {
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
      d.setAuthTag(Buffer.from(tag, 'base64'))
      Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()])
      return true
    } catch {
      return false
    }
  })
  byProvider[provider] ??= { ok: 0, total: 0 }
  byProvider[provider].total++
  if (opened) {
    byProvider[provider].ok++
    ok++
  }
}
for (const [p, c] of Object.entries(byProvider)) console.error(`${p}: ${c.ok}/${c.total}`)
console.log(`${ok}/${rows.length}`)
process.exit(ok === rows.length ? 0 : 1)
