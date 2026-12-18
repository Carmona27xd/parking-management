import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { request } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
const ca = await readFile('/tls/caddy/pki/authorities/local/root.crt')
function get(path) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: 'proxy', port: 443, servername: 'localhost', ca, rejectUnauthorized: true,
      headers: { Host: 'localhost' }, path, timeout: 10000 }, res => {
      const chunks = []; res.on('data', c => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }))
    })
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Health check timed out'))); req.end()
  })
}
let down = false
for (let i = 0; i < 10; i++) {
  const health = await get('/api/health/readiness')
  if (health.status === 503) { assert.deepEqual(health.body, { status: 'DOWN' }); down = true; break }
  await delay(1000)
}
assert.ok(down, 'Readiness must fail when PostgreSQL is unavailable')
const live = await get('/api/health/liveness')
assert.equal(live.status, 200)
assert.deepEqual(live.body, { status: 'UP' })
console.log('Health verified: database outage returns readiness 503, liveness stays 200, internal details are not disclosed.')
