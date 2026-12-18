import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'

const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
let cookie = ''
let csrf = {}
async function request(path, body, expected) {
  const response = await fetch(base + path, {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Cookie: cookie, 'Content-Type': 'application/json', ...csrf },
  })
  if (expected !== undefined) assert.equal(response.status, expected, await response.clone().text())
  return response
}
async function login(username, password) {
  const token = await (await request('/api/auth/csrf')).json()
  csrf = { [token.headerName]: token.token }
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { Cookie: cookie, ...csrf }, body: new URLSearchParams({ username, password }),
  })
  assert.equal(response.status, 204)
  cookie = response.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  const fresh = await (await request('/api/auth/csrf')).json()
  csrf = { [fresh.headerName]: fresh.token }
}
// CSRF creates the initial server session, so retain its cookie before the first login.
const initial = await fetch(base + '/api/auth/csrf')
cookie = initial.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0] ?? ''
const suffix = randomInt(100000, 1000000)
const owner = 'cash' + suffix
const other = 'cashother' + suffix
const password = 'Cash-smoke-test-123!'
await login('admin', process.env.PARKING_ADMIN_PASSWORD)
for (const username of [owner, other]) await request('/api/admin/users', { username, password, role: 'OPERATOR' }, 201)
await login(owner, password)
const stay = await (await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'C' + suffix }, 201)).json()
const quote = await (await request(`/api/parking/stays/${stay.id}/quote`, undefined, 200)).json()
const card = { method: 'CARD', received: quote.amount, expectedAmount: quote.amount }
await request(`/api/parking/stays/${stay.id}/exit`, card, 409)
assert.equal((await (await request('/api/parking/cash')).json()).active, null)
for (const openingCash of [-1, 0.001, null]) await request('/api/parking/cash/shifts', { openingCash }, 400)
const shift = await (await request('/api/parking/cash/shifts', { openingCash: 100 }, 201)).json()
await request('/api/parking/cash/shifts', { openingCash: 0 }, 409)
await request(`/api/parking/stays/${stay.id}/exit`, { ...card, expectedAmount: quote.amount + 1 }, 409)
await request(`/api/parking/stays/${stay.id}/exit`, { ...card, method: 'CASH', received: 0 }, 400)
await request(`/api/parking/stays/${stay.id}/exit`, { ...card, method: 'OTHER' }, 400)
await request(`/api/parking/stays/${stay.id}/exit`, { ...card, received: quote.amount + 1 }, 400)
await request(`/api/parking/stays/${stay.id}/receipt`, undefined, 404)
assert.equal((await (await request('/api/parking/cash')).json()).active.paymentCount, 0)
const paid = await (await request(`/api/parking/stays/${stay.id}/exit`, { ...card, method: 'CASH', received: 1000 }, 200)).json()
assert.equal(paid.receipt.change, 1000 - quote.amount)
assert.equal(paid.receipt.shiftId, shift.id)
assert.equal(paid.receipt.username, owner)
await request(`/api/parking/stays/${stay.id}/exit`, card, 409)
assert.deepEqual(await (await request(`/api/parking/stays/${stay.id}/receipt`, undefined, 200)).json(), paid.receipt)

const second = await (await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'D' + suffix }, 201)).json()
const secondQuote = await (await request(`/api/parking/stays/${second.id}/quote`)).json()
await request(`/api/parking/stays/${second.id}/exit`, { method: 'CARD', received: secondQuote.amount, expectedAmount: secondQuote.amount }, 200)
const totals = (await (await request('/api/parking/cash')).json()).active
assert.equal(totals.paymentCount, 2)
assert.equal(totals.cashTotal, quote.amount)
assert.equal(totals.cardTotal, secondQuote.amount)
assert.equal(totals.expectedCash, 100 + quote.amount)

await login(other, password)
assert.equal((await (await request('/api/parking/cash')).json()).active, null)
await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 0 }, 404)
await login(owner, password)
const concurrent = await (await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'E' + suffix }, 201)).json()
const concurrentQuote = await (await request(`/api/parking/stays/${concurrent.id}/quote`)).json()
const payload = { method: 'CARD', received: concurrentQuote.amount, expectedAmount: concurrentQuote.amount }
const repeated = await Promise.all([request(`/api/parking/stays/${concurrent.id}/exit`, payload), request(`/api/parking/stays/${concurrent.id}/exit`, payload)])
assert.deepEqual(repeated.map(r => r.status).sort(), [200, 409])
assert.equal((await (await request('/api/parking/cash')).json()).active.paymentCount, 3)

const racing = await (await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'F' + suffix }, 201)).json()
const racingQuote = await (await request(`/api/parking/stays/${racing.id}/quote`)).json()
const [payResponse, closeResponse] = await Promise.all([
  request(`/api/parking/stays/${racing.id}/exit`, { method: 'CARD', received: racingQuote.amount, expectedAmount: racingQuote.amount }),
  request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 100 + quote.amount - 5 }),
])
assert.ok([200, 409].includes(payResponse.status))
assert.equal(closeResponse.status, 200, await closeResponse.clone().text())
const closed = await closeResponse.json()
assert.equal(closed.paymentCount, payResponse.status === 200 ? 4 : 3)
assert.equal(closed.difference, -5)
assert.equal(closed.cardTotal, secondQuote.amount + concurrentQuote.amount + (payResponse.status === 200 ? racingQuote.amount : 0))
await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 0 }, 409)
const history = await (await request('/api/parking/cash')).json()
assert.equal(history.active, null)
assert.equal(history.recent[0].id, shift.id)
await request(`/api/parking/stays/${racing.id}/exit`, { method: 'CARD', received: racingQuote.amount, expectedAmount: racingQuote.amount }, 409)
// If closing won the race, collect the remaining stay in a new shift.
const next = await (await request('/api/parking/cash/shifts', { openingCash: 0 }, 201)).json()
if (payResponse.status === 409) await request(`/api/parking/stays/${racing.id}/exit`, { method: 'CARD', received: racingQuote.amount, expectedAmount: racingQuote.amount }, 200)
await request(`/api/parking/cash/shifts/${next.id}/close`, { countedCash: 0 }, 200)
await login('admin', process.env.PARKING_ADMIN_PASSWORD)
const audit = await (await request('/api/admin/audit')).json()
assert.ok(audit.some(e => e.action === 'SHIFT_OPENED' && e.target_shift_id === shift.id && e.actor === owner))
assert.ok(audit.some(e => e.action === 'SHIFT_CLOSED' && e.target_shift_id === shift.id && e.actor === owner))
console.log('Caja: apertura, permisos, pago atómico, efectivo/cambio, tarjeta, recibo, concurrencia y cierre conciliado verificados.')
