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
  return response.status === 403 ? null : response.json()
}
async function login(username, password) {
  const token = await request('/api/auth/csrf')
  csrf = { [token.headerName]: token.token }
  const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Cookie: cookie, ...csrf }, body: new URLSearchParams({ username, password }) })
  assert.equal(response.status, 204)
  cookie = response.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  const fresh = await request('/api/auth/csrf')
  csrf = { [fresh.headerName]: fresh.token }
}
const report = params => request('/api/reports/revenue?' + new URLSearchParams(params))
assert.equal((await fetch(base + '/api/reports/revenue')).status, 401)
await login('admin', process.env.PARKING_ADMIN_PASSWORD)
if (process.env.REVENUE_BOUNDARIES === '1') {
  const result = await report({ from: '2001-02-01', to: '2001-02-02' })
  assert.deepEqual(result.totals, { paymentCount: 4, cashCount: 2, cardCount: 2, cashTotal: 25.3, cardTotal: 45.7, total: 71 })
  assert.deepEqual(result.days.map(d => d.date), ['2001-02-02', '2001-02-01'])
  assert.equal(result.days[0].total, 45.7)
  assert.equal(result.days[1].total, 25.3)
  const cash = await report({ from: '2001-02-01', to: '2001-02-02', method: 'CASH' })
  assert.equal(cash.totals.total, 25.3)
  assert.equal(cash.totals.cardCount, 0)
  assert.equal(cash.days.length, 1)
  assert.equal((await report({ from: '2001-02-02', to: '2001-02-02' })).totals.total, 45.7)
  assert.equal((await report({ from: '2001-02-04', to: '2001-02-04' })).totals.total, 0)
  console.log('Ingresos: límites de medianoche CDMX, decimales exactos, fecha de pago y exclusión de fondos/cambio/salidas sin pago verificados.')
} else {
  const defaults = await report({})
  assert.equal(defaults.timeZone, 'America/Mexico_City')
  assert.equal((Date.parse(defaults.to) - Date.parse(defaults.from)) / 86400000, 29)
  for (const invalid of [
    { method: 'OTHER' }, { method: "' OR 1=1" }, { from: '2026-02-30' }, { to: 'bad' },
    { from: '0000-01-01', to: '0000-01-01' }, { to: '9999-12-31' },
    { from: '2026-12-20', to: '2026-12-01' }, { from: '2000-01-01', to: '2001-01-01' },
  ]) await request('/api/reports/revenue?' + new URLSearchParams(invalid), undefined, 400)
  await report({ from: '2000-01-01', to: '2000-12-31' }) // 366 inclusive days in a leap year.
  const suffix = randomInt(100000, 1000000)
  const password = 'Reports-test-123!'
  await request('/api/admin/users', { username: 'rop' + suffix, password, role: 'OPERATOR' }, 201)
  await request('/api/admin/users', { username: 'rmanager' + suffix, password, role: 'MANAGER' }, 201)
  await login('rop' + suffix, password)
  await request('/api/reports/revenue', undefined, 403)
  await login('rmanager' + suffix, password)
  await report({})
  await request('/api/admin/config', undefined, 403)
  await login('admin', process.env.PARKING_ADMIN_PASSWORD)
  const from = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const end = new Date(from + 'T12:00:00Z'); end.setUTCDate(end.getUTCDate() + 1)
  const range = { from, to: end.toISOString().slice(0, 10) }
  const before = await report(range)
  const shift = await request('/api/parking/cash/shifts', { openingCash: 500 }, 201)
  let cashAmount = 0, cardAmount = 0
  for (const method of ['CASH', 'CARD']) {
    const stay = await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'R' + suffix + (method === 'CASH' ? 'C' : 'D') }, 201)
    const quote = await request(`/api/parking/stays/${stay.id}/quote`)
    const checkout = await request(`/api/parking/stays/${stay.id}/exit`, { method, expectedAmount: quote.amount, received: method === 'CASH' ? quote.amount + 100 : quote.amount })
    if (method === 'CASH') { cashAmount = checkout.receipt.amount; assert.equal(checkout.receipt.change, 100) }
    else cardAmount = checkout.receipt.amount
  }
  const after = await report(range)
  assert.equal(after.totals.paymentCount, before.totals.paymentCount + 2)
  assert.equal(after.totals.cashTotal, before.totals.cashTotal + cashAmount)
  assert.equal(after.totals.cardTotal, before.totals.cardTotal + cardAmount)
  assert.equal(after.totals.total, before.totals.total + cashAmount + cardAmount)
  for (const method of ['CASH', 'CARD']) {
    const filtered = await report({ ...range, method })
    assert.equal(filtered.totals.total, method === 'CASH' ? after.totals.cashTotal : after.totals.cardTotal)
    assert.ok(filtered.days.every(d => method === 'CASH' ? d.cardCount === 0 : d.cashCount === 0))
  }
  assert.equal(after.days.reduce((sum, day) => sum + day.paymentCount, 0), after.totals.paymentCount)
  assert.equal((await report({ from: '1990-01-01', to: '1990-01-02' })).days.length, 0)
  await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 500 + cashAmount })
  assert.deepEqual((await report(range)).totals, after.totals)
  console.log('Ingresos: permisos, validación, pagos reales, filtro por método, totales diarios y conservación al cierre verificados.')
}
