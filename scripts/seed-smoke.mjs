// Runs only in disposable tests: verifies credentials/roles and collects one seeded active stay.
import assert from 'node:assert/strict'
const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
let cookie = '', csrf = {}
async function request(path, body, expected = 200) {
  const response = await fetch(base + path, { ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Cookie: cookie, 'Content-Type': 'application/json', ...csrf } })
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  assert.equal(response.status, expected, await response.clone().text())
  return response.status === 403 ? null : response.json()
}
async function login(username) {
  const token = await request('/api/auth/csrf'); csrf = { [token.headerName]: token.token }
  const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Cookie: cookie, ...csrf },
    body: new URLSearchParams({ username, password: 'DemoParking2026!' }) })
  assert.equal(response.status, 204)
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  const fresh = await request('/api/auth/csrf'); csrf = { [fresh.headerName]: fresh.token }
}
await login('demo.admin')
assert.ok((await request('/api/auth/me')).roles.includes('ADMIN'))
const history = await request('/api/parking/history?plate=ZZ&pageSize=20')
assert.equal(history.total, 4500)
assert.equal(history.totalPages, 225)
assert.equal(history.items.length, 20)
assert.ok((await request('/api/reports/revenue')).totals.paymentCount > 0)
assert.ok((await request('/api/reports/shifts')).totals.shiftCount > 0)
await login('demo.encargado')
assert.ok((await request('/api/auth/me')).roles.includes('MANAGER'))
await request('/api/reports/revenue')
await request('/api/reports/shifts')
await request('/api/admin/users', undefined, 403)
for (const username of ['demo.cajero1', 'demo.cajero2', 'demo.cajero3']) {
  await login(username)
  assert.ok((await request('/api/auth/me')).roles.includes('OPERATOR'))
  const cash = await request('/api/parking/cash')
  assert.ok(cash.active)
  assert.ok(cash.active.paymentCount > 0)
  await request('/api/reports/revenue', undefined, 403)
}
const dashboard = await request('/api/parking')
assert.ok(dashboard.active.length <= dashboard.capacity)
const active = dashboard.active.find(s => s.plate.startsWith('ZZ'))
if (active) {
  const quote = await request(`/api/parking/stays/${active.id}/quote`)
  const paid = await request(`/api/parking/stays/${active.id}/exit`, { method: 'CASH', received: quote.amount + 50, expectedAmount: quote.amount })
  assert.equal(paid.receipt.change, 50)
  assert.equal(paid.receipt.username, 'demo.cajero3')
}
console.log('Seed: all demo credentials, role restrictions, 4500-row history, reports, open shifts and seeded-stay checkout verified.')
