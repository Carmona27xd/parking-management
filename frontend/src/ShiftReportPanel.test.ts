// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ShiftReportPanel from './ShiftReportPanel.vue'
import { accountRequest } from './admin'
import { downloadCsv } from './downloadCsv'
vi.mock('./downloadCsv', () => ({ downloadCsv: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./admin', () => ({ accountRequest: vi.fn() }))
enableAutoUnmount(afterEach)
const cashiers = [{ id: 1, username: 'cashier', active: true }, { id: 2, username: 'old-cashier', active: false }]
const totals = { shiftCount: 21, paymentCount: 4, cashTotal: 50, cardTotal: 40, openingCash: 200,
  expectedCash: 250, countedCash: 250, difference: 0, shortage: 5, surplus: 5 }
const row = { id: 1, username: 'cashier', openedAt: '2026-12-15T12:00:00Z', closedAt: '2026-12-16T12:00:00Z',
  openingCash: 100, paymentCount: 2, cashTotal: 25, cardTotal: 20, expectedCash: 125, countedCash: 120, difference: -5 }
const report = { from: '2026-12-01', to: '2026-12-16', cashierId: null, timeZone: 'America/Mexico_City',
  totals, items: [row], page: 1, pageSize: 20, totalPages: 2 }
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(accountRequest).mockImplementation(path => Promise.resolve(path === '/reports/cashiers' ? cashiers : report))
})

it('muestra totales de todo el filtro y separa faltantes de sobrantes aunque la diferencia neta sea cero', async () => {
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.get('.summary').text()).toContain('21')
  expect(view.text()).toContain('Faltantes: $5.00')
  expect(view.text()).toContain('Sobrantes: $5.00')
  expect(view.text()).toContain('Diferencia neta: $0.00')
  expect(view.get('tbody').text()).toContain('-$5.00')
  expect(view.text()).toContain('old-cashier (inactivo)')
})

it('conserva cajero y fechas aplicados al cambiar de página y reinicia al buscar', async () => {
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#shifts-from').setValue('2026-12-01')
  await view.get('#shifts-to').setValue('2026-12-16')
  await view.get('#shifts-cashier').setValue('2')
  await view.get('#shifts-size').setValue('10')
  await view.get('form').trigger('submit')
  await flushPromises()
  await view.get('#shifts-cashier').setValue('1')
  await view.findAll('button').find(b => b.text() === 'Siguiente')!.trigger('click')
  await flushPromises()
  const calls = vi.mocked(accountRequest).mock.calls.filter(([path]) => path.startsWith('/reports/shifts?'))
  const query = new URLSearchParams(calls.at(-1)![0].split('?')[1])
  expect(query.get('cashierId')).toBe('2')
  expect(query.get('from')).toBe('2026-12-01')
  expect(query.get('to')).toBe('2026-12-16')
  expect(query.get('pageSize')).toBe('10')
  expect(query.get('page')).toBe('2')
  await view.get('form').trigger('submit')
  await flushPromises()
  const latest = new URLSearchParams(vi.mocked(accountRequest).mock.lastCall![0].split('?')[1])
  expect(latest.get('page')).toBe('1')
})

it.each([['2026-12-20', '2026-12-01'], ['2025-01-01', '2026-12-16']])('rechaza el rango inválido %s / %s', async (from, to) => {
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#shifts-from').setValue(from)
  await view.get('#shifts-to').setValue(to)
  await view.get('form').trigger('submit')
  expect(accountRequest).toHaveBeenCalledTimes(2)
  expect(view.get('[role="alert"]').text()).toContain('1 a 366 días')
})

it('muestra el estado vacío sin controles de paginación', async () => {
  vi.mocked(accountRequest).mockImplementation(path => Promise.resolve(path === '/reports/cashiers' ? [] : {
    ...report, items: [], totalPages: 0, totals: { ...totals, shiftCount: 0, paymentCount: 0, cashTotal: 0, cardTotal: 0,
      openingCash: 0, expectedCash: 0, countedCash: 0, difference: 0, shortage: 0, surplus: 0 },
  }))
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.text()).toContain('No hay cierres')
  expect(view.find('nav').exists()).toBe(false)
  expect(view.get('.summary').text()).toContain('$0.00')
})

it('permite reintentar y refresca el reporte después de cerrar caja', async () => {
  vi.mocked(accountRequest).mockRejectedValueOnce(new Error('Sin conexión.'))
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Sin conexión.')
  await view.findAll('button').find(b => b.text() === 'Reintentar cierres')!.trigger('click')
  await flushPromises()
  await view.setProps({ revision: 1 })
  await flushPromises()
  expect(accountRequest).toHaveBeenCalledTimes(6)
  expect(view.find('table').exists()).toBe(true)
})

it('descarga todos los cierres del cajero consultado y muestra un fallo de descarga', async () => {
  vi.mocked(accountRequest).mockImplementation(path => Promise.resolve(path === '/reports/cashiers' ? cashiers : { ...report, cashierId: 2 }))
  vi.mocked(downloadCsv).mockRejectedValueOnce(new Error('No se pudo descargar.'))
  const view = mount(ShiftReportPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#shifts-cashier').setValue('1')
  await view.findAll('button').find(b => b.text() === 'Descargar cierres CSV')!.trigger('click')
  await flushPromises()
  const query = new URLSearchParams(vi.mocked(downloadCsv).mock.lastCall![0].split('?')[1])
  expect(query.get('cashierId')).toBe('2')
  expect(query.has('page')).toBe(false)
  expect(view.get('[role="alert"]').text()).toContain('No se pudo descargar.')
})
