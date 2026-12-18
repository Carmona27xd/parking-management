import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'

const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
let cookie = ''
let csrf = {}
async function request(path, body, expected = 200) {
  const response = await fetch(base + path, {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Cookie: cookie, 'Content-Type': 'application/json', ...csrf },
  })
  cookie = response.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  assert.equal(response.status, expected, await response.clone().text())
  return response.json()
}
assert.equal((await fetch(base + '/api/parking/history')).status, 401)
const token = await request('/api/auth/csrf')
csrf = { [token.headerName]: token.token }
const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Cookie: cookie, ...csrf },
  body: new URLSearchParams({ username: 'admin', password: process.env.PARKING_ADMIN_PASSWORD }) })
assert.equal(login.status, 204)
cookie = login.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
const fresh = await request('/api/auth/csrf')
csrf = { [fresh.headerName]: fresh.token }
const shift = await request('/api/parking/cash/shifts', { openingCash: 0 }, 201)
const prefix = 'H' + randomInt(10000, 100000)
const stays = []
try {
  for (let i = 0; i < 23; i++) {
    const stay = await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: prefix + String(i).padStart(2, '0') }, 201)
    stays.push(stay)
    if (i < 22) {
      const quote = await request(`/api/parking/stays/${stay.id}/quote`)
      await request(`/api/parking/stays/${stay.id}/exit`, { method: 'CARD', received: quote.amount, expectedAmount: quote.amount })
    }
  }
  const history = params => request('/api/parking/history?' + new URLSearchParams({ plate: prefix, ...params }))
  const one = await history({ pageSize: '10' })
  const two = await history({ pageSize: '10', page: '2' })
  const three = await history({ pageSize: '10', page: '3' })
  assert.equal(one.total, 23)
  assert.equal(one.totalPages, 3)
  assert.equal(one.items.length, 10)
  assert.equal(two.items.length, 10)
  assert.equal(three.items.length, 3)
  const combined = [...one.items, ...two.items, ...three.items]
  assert.deepEqual(combined.map(row => row.id), stays.map(row => row.id).reverse())
  assert.equal(new Set(combined.map(row => row.id)).size, 23)
  assert.equal((await history({ page: '999', pageSize: '10' })).page, 3)
  assert.equal((await history({ plate: prefix.toLowerCase().replace('H', 'h') + '-', status: 'ACTIVE' })).total, 1)
  const closed = await history({ status: 'EXITED', pageSize: '100' })
  assert.equal(closed.total, 22)
  assert.ok(closed.items.every(row => row.hasReceipt && row.paymentMethod === 'CARD' && row.enteredBy === 'admin' && row.exitedBy === 'admin'))
  const active = await history({ status: 'ACTIVE' })
  assert.equal(active.items[0].amount, null)
  assert.equal(active.items[0].hasReceipt, false)
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(stays[0].enteredAt))
  assert.equal((await history({ from: date, to: date })).total, 23)
  assert.equal((await history({ to: '2000-01-01' })).total, 0)
  assert.equal((await history({ from: '9998-01-01' })).total, 0)
  const empty = await history({ plate: 'ZZ' + prefix })
  assert.equal(empty.items.length, 0)
  assert.equal(empty.totalPages, 0)
  for (const invalid of [
    { page: '0' }, { page: '-1' }, { page: '1.5' }, { page: '2147483648' },
    { pageSize: '0' }, { pageSize: '101' }, { pageSize: 'bad' }, { status: 'UNKNOWN' },
    { plate: '%' }, { plate: '_' }, { plate: "' OR 1=1" }, { plate: '---' },
    { from: '2026-02-30' }, { to: '2026-13-01' }, { from: '0000-01-01' },
    { from: '2026-12-20', to: '2026-12-01' },
  ]) await request('/api/parking/history?' + new URLSearchParams(invalid), undefined, 400)
  const receipt = await request(`/api/parking/stays/${closed.items[0].id}/receipt`)
  assert.equal(receipt.stayId, closed.items[0].id)
} finally {
  const last = stays.at(-1)
  if (last) {
    const quoteResponse = await fetch(base + `/api/parking/stays/${last.id}/quote`, { headers: { Cookie: cookie } })
    if (quoteResponse.ok) {
      const quote = await quoteResponse.json()
      await request(`/api/parking/stays/${last.id}/exit`, { method: 'CARD', received: quote.amount, expectedAmount: quote.amount })
    }
  }
  await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 0 })
}
console.log('Historial: autenticación, búsqueda parcial, fechas CDMX, estados, más de 20 registros, paginación, validación y comprobantes verificados.')
