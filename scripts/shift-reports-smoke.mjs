import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
let cookie = ''
let csrf = {}
async function request(path, body, expected = 200) {
  const response = await fetch(base + path, { ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Cookie: cookie, 'Content-Type': 'application/json', ...csrf } })
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  assert.equal(response.status, expected, await response.clone().text())
  return response.status === 403 ? null : response.json()
}
async function login(username, password) {
  const token = await request('/api/auth/csrf'); csrf = { [token.headerName]: token.token }
  const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Cookie: cookie, ...csrf }, body: new URLSearchParams({ username, password }) })
  assert.equal(response.status, 204)
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  const fresh = await request('/api/auth/csrf'); csrf = { [fresh.headerName]: fresh.token }
}
const report = params => request('/api/reports/shifts?' + new URLSearchParams(params))
assert.equal((await fetch(base + '/api/reports/shifts')).status, 401)
await login('admin', process.env.PARKING_ADMIN_PASSWORD)
if (process.env.SHIFT_REPORT_FIXTURES === '1') {
  const options = await request('/api/reports/cashiers')
  const a = options.find(c => c.username === 'shift-fixture-a')
  const b = options.find(c => c.username === 'shift-fixture-b')
  assert.ok(a && b)
  assert.equal(b.active, false)
  const range = { from: '2002-02-01', to: '2002-02-02', pageSize: '10' }
  const one = await report(range)
  const two = await report({ ...range, page: '2' })
  const three = await report({ ...range, page: '3' })
  assert.equal(one.totals.shiftCount, 24)
  assert.equal(one.totalPages, 3)
  assert.equal(one.items.length, 10)
  assert.equal(two.items.length, 10)
  assert.equal(three.items.length, 4)
  assert.deepEqual(one.totals, two.totals)
  assert.equal(one.totals.openingCash, 330)
  assert.equal(one.totals.expectedCash, 332.5)
  assert.equal(one.totals.countedCash, 332.5)
  assert.equal(one.totals.difference, 0)
  assert.equal(one.totals.shortage, 5)
  assert.equal(one.totals.surplus, 5)
  assert.equal(one.totals.paymentCount, 2)
  assert.equal(one.totals.cashTotal, 2.5)
  assert.equal(one.totals.cardTotal, 1.25)
  const all = [...one.items, ...two.items, ...three.items]
  assert.equal(new Set(all.map(s => s.id)).size, 24)
  const tied = all.filter(s => s.closedAt === all.at(-1).closedAt).map(s => s.id)
  assert.deepEqual(tied, [...tied].sort((a, b) => b - a))
  assert.equal((await report({ ...range, cashierId: String(a.id) })).totals.shiftCount, 13)
  assert.equal((await report({ ...range, cashierId: String(b.id) })).totals.shiftCount, 11)
  assert.equal((await report({ ...range, from: '2002-02-02' })).totals.shiftCount, 1)
  assert.equal((await report({ ...range, page: '999' })).page, 3)
  console.log('Cierres: medianoche CDMX, paginación sin duplicados, cajeros inactivos, turnos abiertos excluidos y faltantes/sobrantes separados verificados.')
} else {
  const initial = await report({})
  assert.equal(initial.timeZone, 'America/Mexico_City')
  assert.equal((Date.parse(initial.to) - Date.parse(initial.from)) / 86400000, 29)
  for (const invalid of [{ page: '0' }, { page: '1.5' }, { pageSize: '101' }, { pageSize: '0' },
    { cashierId: '-1' }, { cashierId: 'bad' }, { cashierId: "1 OR 1=1" }, { from: '2026-02-30' },
    { from: '2026-12-20', to: '2026-12-01' }, { from: '2000-01-01', to: '2001-01-01' }, { from: '0000-01-01' }])
    await request('/api/reports/shifts?' + new URLSearchParams(invalid), undefined, 400)
  const suffix = randomInt(100000, 1000000), password = 'Shift-report-test-123!'
  const operator = await request('/api/admin/users', { username: 'srop' + suffix, password, role: 'OPERATOR' }, 201)
  await request('/api/admin/users', { username: 'srmanager' + suffix, password, role: 'MANAGER' }, 201)
  await login(operator.username, password)
  await request('/api/reports/shifts', undefined, 403)
  await request('/api/reports/cashiers', undefined, 403)
  const shift = await request('/api/parking/cash/shifts', { openingCash: 100 }, 201)
  const amounts = []
  for (const method of ['CASH', 'CARD']) {
    const stay = await request('/api/parking/stays', { brand: 'Nissan', model: 'Versa', color: 'Azul', plate: 'S' + suffix + (method === 'CASH' ? 'C' : 'D') }, 201)
    const quote = await request(`/api/parking/stays/${stay.id}/quote`)
    await request(`/api/parking/stays/${stay.id}/exit`, { method, received: quote.amount, expectedAmount: quote.amount })
    amounts.push(quote.amount)
  }
  await login('srmanager' + suffix, password)
  assert.equal((await report({ cashierId: String(operator.id) })).totals.shiftCount, 0)
  await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 0 }, 404)
  await login(operator.username, password)
  const closed = await request(`/api/parking/cash/shifts/${shift.id}/close`, { countedCash: 100 + amounts[0] - 5 })
  await login('srmanager' + suffix, password)
  const result = await report({ cashierId: String(operator.id) })
  assert.equal(result.totals.shiftCount, 1)
  assert.equal(result.totals.paymentCount, 2)
  assert.equal(result.totals.cashTotal, amounts[0])
  assert.equal(result.totals.cardTotal, amounts[1])
  assert.equal(result.totals.expectedCash, 100 + amounts[0])
  assert.equal(result.totals.countedCash, 95 + amounts[0])
  assert.equal(result.totals.shortage, 5)
  assert.equal(result.totals.surplus, 0)
  assert.equal(result.totals.difference, -5)
  assert.deepEqual(result.items[0], closed)
  const options = await request('/api/reports/cashiers')
  assert.equal(options.find(c => c.id === operator.id).username, operator.username)
  await request('/api/admin/users', undefined, 403)
  const empty = await report({ cashierId: '9223372036854775807' })
  assert.equal(empty.totals.shiftCount, 0)
  assert.equal(empty.totalPages, 0)
  assert.equal(empty.page, 1)
  assert.deepEqual(empty.items, [])
  assert.equal(empty.totals.difference, 0)
  console.log('Cierres: permisos, filtros, pagos reales, resumen conciliado, exclusión de turnos abiertos y consulta de otros cajeros verificados.')
}
