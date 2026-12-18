import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const base = process.env.PARKING_URL ?? 'http://127.0.0.1:8080'
let cookie = '', csrf = {}
async function request(path, body, expected = 200) {
  const response = await fetch(base + path, { ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: { Cookie: cookie, 'Content-Type': 'application/json', ...csrf } })
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  assert.equal(response.status, expected, await response.clone().text())
  return response
}
async function login(username, password) {
  const token = await (await request('/api/auth/csrf')).json(); csrf = { [token.headerName]: token.token }
  const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Cookie: cookie, ...csrf }, body: new URLSearchParams({ username, password }) })
  assert.equal(response.status, 204)
  cookie = response.headers.getSetCookie().find(v => v.startsWith('JSESSIONID='))?.split(';')[0] ?? cookie
  const fresh = await (await request('/api/auth/csrf')).json(); csrf = { [fresh.headerName]: fresh.token }
}
function parseCsv(bytes) {
  assert.deepEqual([...bytes.slice(0, 3)], [239, 187, 191], 'UTF-8 BOM required')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const rows = []; let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\r') {
      assert.equal(text[++i], '\n')
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  assert.equal(quoted, false)
  assert.equal(field, '')
  assert.equal(row.length, 0)
  assert.ok(rows.length >= 1)
  const [header, ...items] = rows
  for (const row of items) assert.equal(row.length, header.length)
  return { header, items: items.map(row => Object.fromEntries(header.map((key, i) => [key, row[i]]))) }
}
async function csv(path, filename) {
  const response = await request(path)
  assert.match(response.headers.get('Content-Type'), /^text\/csv;charset=UTF-8$/i)
  assert.match(response.headers.get('Content-Disposition'), /attachment/)
  assert.ok(response.headers.get('Content-Disposition').includes(filename))
  assert.match(response.headers.get('Cache-Control'), /no-store/)
  return parseCsv(new Uint8Array(await response.arrayBuffer()))
}
const deadline = Date.now() + 60_000
let ready = false
while (Date.now() < deadline) {
  const response = await fetch(base + '/api/parking/history.csv').catch(() => undefined)
  if (response?.status === 401) { ready = true; break }
  if (response && ![502, 503, 504].includes(response.status)) assert.equal(response.status, 401)
  await delay(1000)
}
assert.ok(ready, 'API did not become ready')
for (const path of ['/api/parking/history.csv', '/api/reports/revenue.csv', '/api/reports/shifts.csv'])
  assert.equal((await fetch(base + path)).status, 401)
await login('admin', process.env.PARKING_ADMIN_PASSWORD)
const historyPath = '/api/parking/history.csv?plate=CSV&from=2003-02-01&to=2003-02-01'
const history = await csv(historyPath + '&page=2&pageSize=1', 'historial.csv')
assert.equal(history.items.length, 105, 'must include every batch, not a UI page')
assert.equal(new Set(history.items.map(row => row.Folio)).size, 105)
const queried = await (await request('/api/parking/history?plate=CSV&pageSize=100')).json()
assert.deepEqual(history.items.slice(0, 100).map(row => row.Folio), queried.items.map(row => String(row.id)))
assert.equal(history.items[0].Placa, 'CSV105')
assert.equal(history.items[0].Salida_CDMX, '')
assert.equal(history.items[0].Importe_MXN, '')
assert.equal(history.items[1].Tarifa_MXN, '10.25')
assert.ok(history.items[0].Entrada_CDMX.endsWith('-06:00'))
assert.equal(history.items[0].Responsable_entrada, "'=1+1")
assert.equal(history.items[1].Responsable_entrada, 'csv,"cajero"\nlinea')
assert.equal((await csv(historyPath + '&status=EXITED', 'historial.csv')).items.length, 104)
assert.equal((await csv(historyPath + '&status=ACTIVE', 'historial.csv')).items.length, 1)
assert.equal((await csv('/api/parking/history.csv?plate=RPTBOUND2', 'historial.csv')).items[0].Tiene_comprobante, 'Sí')
const revenuePath = '/api/reports/revenue.csv?from=2001-02-01&to=2001-02-02'
const revenue = await csv(revenuePath, 'ingresos.csv')
assert.equal(revenue.items.length, 2)
assert.equal(revenue.items[0].Fecha_cobro_CDMX, '2001-02-02')
assert.equal(revenue.items[0].Total_MXN, '45.70')
assert.equal(revenue.items[1].Total_MXN, '25.30')
assert.equal((await csv(revenuePath + '&method=CASH', 'ingresos.csv')).items.length, 1)
const shiftsPath = '/api/reports/shifts.csv?from=2003-02-02&to=2003-02-02'
const shifts = await csv(shiftsPath + '&pageSize=1&page=999', 'cierres-caja.csv')
assert.equal(shifts.items.length, 105)
assert.equal(new Set(shifts.items.map(row => row.Turno)).size, 105)
assert.ok(shifts.items.some(row => row.Cajero === "'=1+1"))
assert.ok(shifts.items.some(row => row.Cajero === 'csv,"cajero"\nlinea'))
assert.ok(shifts.items.some(row => row.Diferencia_MXN === '-1.00'))
const totals = await (await request('/api/reports/shifts?from=2003-02-02&to=2003-02-02')).json()
assert.equal(shifts.items.reduce((sum, r) => sum + Number(r.Faltante_MXN), 0), totals.totals.shortage)
assert.equal(shifts.items.reduce((sum, r) => sum + Number(r.Sobrante_MXN), 0), totals.totals.surplus)
const cashierId = (await (await request('/api/reports/cashiers')).json()).find(c => c.username === '=1+1').id
assert.equal((await csv(shiftsPath + '&cashierId=' + cashierId, 'cierres-caja.csv')).items.length, 53)
for (const [path, filename] of [['/api/parking/history.csv?plate=NORESULTS', 'historial.csv'],
  ['/api/reports/revenue.csv?from=1990-01-01&to=1990-01-01', 'ingresos.csv'],
  ['/api/reports/shifts.csv?from=1990-01-01&to=1990-01-01', 'cierres-caja.csv']])
  assert.equal((await csv(path, filename)).items.length, 0)
for (const path of ['/api/parking/history.csv?plate=%25', '/api/reports/revenue.csv?method=OTHER',
  '/api/reports/shifts.csv?cashierId=-1', '/api/reports/shifts.csv?from=2026-12-20&to=2026-12-01']) {
  const response = await request(path, undefined, 400)
  assert.match(response.headers.get('Content-Type'), /json/)
}
const suffix = randomInt(100000, 1000000), password = 'Csv-smoke-test-123!'
for (const [prefix, role] of [['csvop', 'OPERATOR'], ['csvmgr', 'MANAGER']])
  await request('/api/admin/users', { username: prefix + suffix, password, role }, 201)
await login('csvop' + suffix, password)
await csv(historyPath, 'historial.csv')
await request(revenuePath, undefined, 403)
await request(shiftsPath, undefined, 403)
await login('csvmgr' + suffix, password)
await csv(revenuePath, 'ingresos.csv')
await csv(shiftsPath, 'cierres-caja.csv')
console.log('CSV: filtros, 105 registros completos, permisos, decimales, CDMX, BOM, comillas/saltos, texto seguro y resultados vacíos verificados.')
