import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { request as httpsRequest } from 'node:https'
import { request as httpRequest } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
const domain = process.env.PARKING_DOMAIN
assert.equal(domain, 'localhost', 'This smoke test only runs against local TLS; it does not contact public domains')
let ca, cookie = '', csrf = {}
function request(path, { secure = true, method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = (secure ? httpsRequest : httpRequest)({ hostname: 'proxy', port: secure ? 443 : 80,
      ...(secure ? { servername: domain, ca, rejectUnauthorized: true } : {}),
      path, method, headers: { Host: domain, Cookie: cookie, ...headers }, timeout: 10000 }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('HTTPS request timed out')))
    if (body) req.write(body)
    req.end()
  })
}
const deadline = Date.now() + 90_000
let ready = false
while (Date.now() < deadline) {
  try {
    ca = await readFile('/tls/caddy/pki/authorities/local/root.crt')
    if ((await request('/api/health/readiness')).status === 200) { ready = true; break }
  } catch {}
  await delay(1000)
}
assert.ok(ready, 'HTTPS deployment did not become ready')
const redirect = await request('/', { secure: false })
assert.ok([301, 302, 307, 308].includes(redirect.status))
assert.match(redirect.headers.location, /^https:\/\/localhost\//)
const home = await request('/')
assert.equal(home.status, 200)
assert.match(home.text, /Estacionamiento/)
const health = await request('/api/health/readiness')
assert.deepEqual(JSON.parse(health.text), { status: 'UP' })
assert.equal((await request('/api/parking')).status, 401)
assert.equal((await request('/api/env')).status, 401)
const tokenResponse = await request('/api/auth/csrf')
cookie = tokenResponse.headers['set-cookie'].find(c => c.startsWith('JSESSIONID=')).split(';')[0]
assert.ok(tokenResponse.headers['set-cookie'].every(c => /; Secure/i.test(c) && /; HttpOnly/i.test(c) && /SameSite=Lax/i.test(c)))
const token = JSON.parse(tokenResponse.text); csrf = { [token.headerName]: token.token }
const login = await request('/api/auth/login', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ username: 'admin', password: (await readFile('/run/secrets/admin_password', 'utf8')).trim() }).toString() })
assert.equal(login.status, 204, login.text)
cookie = login.headers['set-cookie']?.find(c => c.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
const fresh = JSON.parse((await request('/api/auth/csrf')).text); csrf = { [fresh.headerName]: fresh.token }
assert.match((await request('/api/auth/me')).text, /ADMIN/)
assert.match((await request('/api/auth/me')).headers['strict-transport-security'], /max-age=/)
const spoofed = await request('/api/auth/me', { headers: { Forwarded: 'proto=http;host=evil.invalid', 'X-Forwarded-Proto': 'http' } })
assert.equal(spoofed.status, 200)
assert.match(spoofed.headers['strict-transport-security'], /max-age=/)
async function post(path, body, status = 200) {
  const result = await request(path, { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal(result.status, status, result.text)
  return JSON.parse(result.text)
}
const rejected = await request('/api/parking/stays', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"plate":"TLS123"}' })
assert.equal(rejected.status, 403)
const shift = await post('/api/parking/cash/shifts', { openingCash: 100 }, 201)
const stay = await post('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'TLS123' }, 201)
const quote = JSON.parse((await request(`/api/parking/stays/${stay.id}/quote`)).text)
const paid = await post(`/api/parking/stays/${stay.id}/exit`, { method: 'CASH', expectedAmount: quote.amount, received: quote.amount + 10 })
assert.equal(paid.receipt.change, 10)
await post(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 100 + quote.amount })
const csv = await request('/api/parking/history.csv?plate=TLS123')
assert.equal(csv.status, 200)
assert.match(csv.headers['content-type'], /text\/csv/)
assert.match(csv.text, /TLS123/)
assert.equal((await request('/api/reports/revenue')).status, 200)
const logout = await request('/api/auth/logout', { method: 'POST', headers: csrf })
assert.equal(logout.status, 204)
assert.equal((await request('/api/parking')).status, 401)
console.log('Deployment: trusted local TLS, HTTP redirect, health, secure cookies, HSTS, CSRF, sessions and parking/payment/CSV flow verified.')
