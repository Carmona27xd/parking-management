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
  assert.equal(response.status, 204)
  await token()
}
async function post(path, data, status) {
  if (path.endsWith('/exit') && status === 200) {
    const quote = await (await request('/api/parking' + path.replace('/exit', '/quote'))).json()
    data = { method: 'CARD', received: quote.amount, expectedAmount: quote.amount }
  }
  const response = await request('/api/parking' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...csrf },
    body: JSON.stringify(data),
  })
  const body = await response.json()
  assert.equal(response.status, status, JSON.stringify(body))
  return path.endsWith('/exit') && status === 200 ? body.stay : body
}
async function configure(data, status = 200) {
  const response = await request('/api/admin/config', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...csrf }, body: JSON.stringify(data),
  })
  assert.equal(response.status, status, await response.clone().text())
  return response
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
const adminShift = await (await request('/api/parking/cash/shifts', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ openingCash: 0 }) })).json()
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
const operatorShift = await (await request('/api/parking/cash/shifts', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ openingCash: 0 }) })).json()
assert.equal((await request('/api/admin/users')).status, 403)
assert.equal((await request('/api/admin/audit')).status, 403)
assert.equal((await request('/api/admin/config')).status, 403)
await configure({ capacity: 100, hourlyRate: 1 }, 403)
const home = await fetch(base)
assert.equal(home.status, 200)
assert.match(await home.text(), /Estacionamiento/)

await post('/stays', { plate }, 400)
const entered = await post('/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: plate.toLowerCase() }, 201)
assert.equal(entered.plate, plate)
await post('/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate }, 409)
const during = await (await request('/api/parking')).json()
assert.equal(during.active.length, initial.active.length + 1)

await signIn('admin', process.env.PARKING_ADMIN_PASSWORD)
const originalConfig = await (await request('/api/admin/config')).json()
for (const invalid of [
  { capacity: 0, hourlyRate: 25 }, { capacity: 1.5, hourlyRate: 25 },
  { capacity: null, hourlyRate: 25 }, { capacity: 12, hourlyRate: null },
  { capacity: 12, hourlyRate: 0 }, { capacity: 12, hourlyRate: 1.001 },
  { capacity: 12, hourlyRate: 100000000 }, { capacity: 2147483648, hourlyRate: 25 },
]) await configure(invalid, 400)
const second = await post('/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: plate + 'B' }, 201)
const occupied = initial.active.length + 2
await configure({ capacity: occupied - 1, hourlyRate: 37.50 }, 409)
assert.deepEqual(await (await request('/api/admin/config')).json(), originalConfig)
await configure({ capacity: occupied, hourlyRate: 37.50 })
await post('/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: plate + 'C' }, 409)
const secondExit = await post('/stays/' + second.id + '/exit', {}, 200)
assert.equal(secondExit.amount, second.hourlyRate)
const newRateStay = await post('/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: plate + 'C' }, 201)
assert.equal(newRateStay.hourlyRate, 37.50)
assert.equal((await post('/stays/' + newRateStay.id + '/exit', {}, 200)).amount, 37.50)
await signIn(operator, operatorPassword)

const exited = await post('/stays/' + entered.id + '/exit', {}, 200)
assert.equal(exited.amount, entered.hourlyRate)
assert.ok(exited.exitedAt)
await post('/stays/' + entered.id + '/exit', {}, 409)

const returning = await post('/stays', { plate, brand: 'Nissan', model: 'Versa', color: 'Rojo' }, 201)
assert.ok(entered.vehicleId > 0)
assert.equal(returning.vehicleId, entered.vehicleId)
assert.equal((await (await request('/api/parking/vehicles?plate=' + plate)).json()).color, 'Rojo')
await post('/stays/' + returning.id + '/exit', {}, 200)
const after = await (await request('/api/parking')).json()
assert.equal(after.active.length, initial.active.length)
assert.ok(after.recent.some(stay => stay.id === entered.id && stay.color === 'Azul'))
await signIn('admin', process.env.PARKING_ADMIN_PASSWORD)
const auditBeforeNoop = await (await request('/api/admin/audit')).json()
await configure({ capacity: occupied, hourlyRate: 37.50 })
assert.equal((await (await request('/api/admin/audit')).json()).length, auditBeforeNoop.length)
await configure(originalConfig)
const audit = await (await request('/api/admin/audit')).json()
const configEvent = audit.find(event => event.action === 'CONFIG_UPDATED' && JSON.parse(event.new_config).hourlyRate === 37.50)
assert.ok(configEvent)
assert.equal(configEvent.actor, 'admin')
assert.deepEqual(JSON.parse(configEvent.previous_config), originalConfig)
assert.equal(JSON.parse(configEvent.new_config).capacity, occupied)
assert.ok(audit.some(event => event.action === 'STAY_ENTERED' && event.actor === operator && event.target_stay_id === entered.id))
assert.ok(audit.some(event => event.action === 'STAY_EXITED' && event.actor === operator && event.target_stay_id === entered.id))
await request(`/api/parking/cash/shifts/${adminShift.id}/close`, { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ countedCash: 0 }) })
await signIn(operator, operatorPassword)
await request(`/api/parking/cash/shifts/${operatorShift.id}/close`, { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ countedCash: 0 }) })
assert.equal((await request('/api/auth/logout', { method: 'POST', headers: csrf })).status, 204)
assert.equal((await request('/api/parking')).status, 401)
console.log('Sesiones, roles, CSRF, auditoría, capacidad, tarifas y conservación de la tarifa original verificados.')
await import('./cash-smoke.mjs')
await import('./history-smoke.mjs')
await import('./revenue-smoke.mjs')
await import('./shift-reports-smoke.mjs')
