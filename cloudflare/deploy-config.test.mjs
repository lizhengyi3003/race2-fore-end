import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('production configuration targets the maintained assessment origin and domain', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
  assert.equal(config.name, 'race-fore-end')
  assert.equal(config.vars.BACKEND_ORIGIN, 'https://assess-api.feichuan.ltd')
  assert.deepEqual(config.routes, [{ pattern: 'assess.feichuan.ltd', custom_domain: true }])
})
