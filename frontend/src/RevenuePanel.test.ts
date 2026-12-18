// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import RevenuePanel from './RevenuePanel.vue'
import { accountRequest } from './admin'
import { downloadCsv } from './downloadCsv'
vi.mock('./downloadCsv', () => ({ downloadCsv: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./admin', () => ({ accountRequest: vi.fn() }))
enableAutoUnmount(afterEach)
beforeEach(() => vi.resetAllMocks())
const totals = { paymentCount: 4, cashCount: 2, cardCount: 2, cashTotal: 75.5, cardTotal: 44.25, total: 119.75 }
const report = { from: '2026-12-01', to: '2026-12-14', method: 'ALL', timeZone: 'America/Mexico_City', totals,
  days: [{ ...totals, date: '2026-12-14' }] }

it('consulta los últimos 30 días por defecto y muestra totales y desglose diario', async () => {
  vi.mocked(accountRequest).mockResolvedValue(report)
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  const query = new URLSearchParams(vi.mocked(accountRequest).mock.lastCall![0].split('?')[1])
  expect(query.get('method')).toBe('ALL')
  expect((Date.parse(query.get('to')!) - Date.parse(query.get('from')!)) / 86400000).toBe(29)
  expect(view.get('.summary').text()).toContain('$119.75')
  expect(view.get('.summary').text()).toContain('4 pagos')
  expect(view.get('tbody').text()).toContain('14/12/2026')
  expect(view.get('tfoot').text()).toContain('$119.75')
})

it('envía fechas y método seleccionados y muestra el rango realmente consultado', async () => {
  vi.mocked(accountRequest).mockResolvedValueOnce(report).mockResolvedValueOnce({ ...report, method: 'CASH' })
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#revenue-from').setValue('2026-12-01')
  await view.get('#revenue-to').setValue('2026-12-14')
  await view.get('#revenue-method').setValue('CASH')
  await view.get('form').trigger('submit')
  await flushPromises()
  const query = new URLSearchParams(vi.mocked(accountRequest).mock.lastCall![0].split('?')[1])
  expect(query.get('from')).toBe('2026-12-01')
  expect(query.get('to')).toBe('2026-12-14')
  expect(query.get('method')).toBe('CASH')
  expect(view.get('.revenue-range').text()).toContain('Efectivo')
  await view.get('#revenue-method').setValue('CARD')
  expect(view.get('.revenue-range').text()).toContain('Efectivo')
})

it.each([['2026-12-20', '2026-12-01'], ['2025-01-01', '2026-12-14']])('rechaza el rango inválido %s a %s', async (from, to) => {
  vi.mocked(accountRequest).mockResolvedValue(report)
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#revenue-from').setValue(from)
  await view.get('#revenue-to').setValue(to)
  await view.get('form').trigger('submit')
  expect(accountRequest).toHaveBeenCalledTimes(1)
  expect(view.get('[role="alert"]').text()).toContain('1 a 366 días')
})

it('muestra ceros y estado vacío cuando no existen pagos', async () => {
  vi.mocked(accountRequest).mockResolvedValue({ ...report, totals: { paymentCount: 0, cashCount: 0, cardCount: 0, cashTotal: 0, cardTotal: 0, total: 0 }, days: [] })
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.text()).toContain('No hay pagos registrados')
  expect(view.get('.summary').text()).toContain('$0.00')
  expect(view.find('table').exists()).toBe(false)
})

it('permite reintentar y refresca con los filtros aplicados después de un cobro', async () => {
  vi.mocked(accountRequest).mockRejectedValueOnce(new Error('Sin conexión.')).mockResolvedValue(report)
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Sin conexión.')
  await view.findAll('button').find(b => b.text() === 'Reintentar reporte')!.trigger('click')
  await flushPromises()
  await view.get('#revenue-method').setValue('CARD')
  await view.setProps({ revision: 1 })
  await flushPromises()
  const query = new URLSearchParams(vi.mocked(accountRequest).mock.lastCall![0].split('?')[1])
  expect(query.get('method')).toBe('ALL')
  expect(accountRequest).toHaveBeenCalledTimes(3)
})

it('exporta las fechas y método del reporte mostrado, no los cambios pendientes', async () => {
  vi.mocked(accountRequest).mockResolvedValue(report)
  const view = mount(RevenuePanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#revenue-method').setValue('CARD')
  await view.findAll('button').find(b => b.text() === 'Descargar ingresos CSV')!.trigger('click')
  await flushPromises()
  const query = new URLSearchParams(vi.mocked(downloadCsv).mock.lastCall![0].split('?')[1])
  expect(query.get('from')).toBe(report.from)
  expect(query.get('to')).toBe(report.to)
  expect(query.get('method')).toBe('ALL')
})
