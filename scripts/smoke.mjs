import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
const endpoint = base + '/api/parking'
const plate = 'QA' + randomInt(100000, 1000000)

let cookie = ''
let csrf = {}
async function request(path, options = {}) {
  const response = await fetch(base + path, { ...options, headers: { Cookie: cookie, ...options.headers } })
  const setCookie = response.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))
  if (setCookie) cookie = setCookie.split(';')[0]
  return response
}
async function token() {
  const value = await (await request('/api/auth/csrf')).json()
  csrf = { [value.headerName]: value.token }
}
async function signIn(username, password) {
  await token()
  const response = await request('/api/auth/login', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password }).toString() })
  assert.equal(response.status, 200)
  await token()
}
async function post(path, data, status) {
  const response = await request('/api/parking' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...csrf },
    body: JSON.stringify(data),
  })
  const body = await response.json()
  assert.equal(response.status, status, JSON.stringify(body))
  return body
}

const deadline = Date.now() + 60_000
let initial
while (!initial && Date.now() < deadline) {
  const response = await fetch(endpoint).catch(() => undefined)
  if (response?.status === 401) initial = true
  else await delay(1000)
}
assert.ok(initial, 'Spring Boot did not become ready')
assert.equal((await fetch(endpoint)).status, 401)
await token()
const rejected = await request('/api/auth/login', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'admin', password: 'invalid-password' }).toString() })
assert.equal(rejected.status, 401)
await signIn('admin', process.env.PARKING_ADMIN_PASSWORD)
initial = await (await request('/api/parking')).json()
const operator = 'op' + randomInt(100000, 1000000)
const operatorPassword = 'Smoke-password-1234'
const created = await request('/api/admin/users', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: operator, password: operatorPassword, role: 'OPERATOR' }) })
assert.equal(created.status, 201)
assert.equal('password_hash' in await created.json(), false)
const duplicate = await request('/api/admin/users', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: operator.toUpperCase(), password: operatorPassword, role: 'OPERATOR' }) })
assert.equal(duplicate.status, 409)
assert.equal((await request('/api/parking/stays', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plate }) })).status, 403)
await signIn(operator, operatorPassword)
assert.equal((await request('/api/admin/users')).status, 403)
assert.equal((await request('/api/admin/audit')).status, 403)
const home = await fetch(base)
assert.equal(home.status, 200)
assert.match(await home.text(), /Estacionamiento/)

const entered = await post('/stays', { plate: plate.toLowerCase() }, 201)
assert.equal(entered.plate, plate)
await post('/stays', { plate }, 409)
const during = await (await request('/api/parking')).json()
assert.equal(during.active.length, initial.active.length + 1)

const exited = await post('/stays/' + entered.id + '/exit', {}, 200)
assert.equal(exited.amount, entered.hourlyRate)
assert.ok(exited.exitedAt)
await post('/stays/' + entered.id + '/exit', {}, 409)

const after = await (await request('/api/parking')).json()
assert.equal(after.active.length, initial.active.length)
assert.ok(after.recent.some(stay => stay.id === entered.id))
await signIn('admin', process.env.PARKING_ADMIN_PASSWORD)
const audit = await (await request('/api/admin/audit')).json()
assert.ok(audit.some(event => event.action === 'STAY_ENTERED' && event.actor === operator && event.target_stay_id === entered.id))
assert.ok(audit.some(event => event.action === 'STAY_EXITED' && event.actor === operator && event.target_stay_id === entered.id))
assert.equal((await request('/api/auth/logout', { method: 'POST', headers: csrf })).status, 200)
assert.equal((await request('/api/parking')).status, 401)
console.log('Sesiones, roles, CSRF, auditoría y flujo de estacionamiento verificados.')
