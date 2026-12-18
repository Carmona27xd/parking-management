// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import HistoryPanel from './HistoryPanel.vue'
import { parkingRequest } from './api'
import { downloadCsv } from './downloadCsv'
vi.mock('./downloadCsv', () => ({ downloadCsv: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./api', () => ({ parkingRequest: vi.fn() }))
enableAutoUnmount(afterEach)
beforeEach(() => vi.resetAllMocks())
const row = { id: 3, plate: 'ABC123', enteredAt: '2026-12-13T06:30:00Z', exitedAt: null, hourlyRate: 25,
  amount: null, enteredBy: 'operator', exitedBy: null, paymentMethod: null, hasReceipt: false }
const page = { items: [row], total: 21, page: 1, pageSize: 20, totalPages: 2 }

it('consulta el historial y conserva los filtros aplicados al pasar de página', async () => {
  vi.mocked(parkingRequest).mockResolvedValueOnce(page).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({ ...page, page: 2, items: [{ ...row, id: 1 }] })
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.text()).toContain('Mostrando 1–1 de 21')
  expect(view.get('button').text()).toBe('Buscar historial')
  await view.get('#history-plate').setValue('ABC-123')
  await view.get('#history-status').setValue('ACTIVE')
  await view.get('#history-from').setValue('2026-12-01')
  await view.get('#history-to').setValue('2026-12-13')
  await view.get('form').trigger('submit')
  await flushPromises()
  await view.get('#history-plate').setValue('DRAFT')
  await view.findAll('button').find(b => b.text() === 'Siguiente')!.trigger('click')
  await flushPromises()
  const params = new URLSearchParams(vi.mocked(parkingRequest).mock.calls[2]![0]!.split('?')[1])
  expect(params.get('page')).toBe('2')
  expect(params.get('plate')).toBe('ABC-123')
  expect(params.get('status')).toBe('ACTIVE')
  expect(params.get('from')).toBe('2026-12-01')
  expect(view.text()).toContain('Página 2 de 2')
})

it('muestra estancias históricas sin pago y permite consultar comprobantes existentes', async () => {
  vi.mocked(parkingRequest).mockResolvedValue({ ...page, items: [row, { ...row, id: 4, exitedAt: row.enteredAt,
    amount: 25, paymentMethod: 'CASH', hasReceipt: true, exitedBy: 'cashier' }] })
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.text()).toContain('Sin comprobante')
  expect(view.text()).toContain('cashier')
  expect(view.text()).toContain('Efectivo')
  await view.findAll('button').find(b => b.text() === 'Ver comprobante')!.trigger('click')
  expect(view.emitted('receipt')?.[0]).toEqual([4])
})

it('rechaza fechas invertidas sin solicitar otra página', async () => {
  vi.mocked(parkingRequest).mockResolvedValue(page)
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#history-from').setValue('2026-12-20')
  await view.get('#history-to').setValue('2026-12-01')
  await view.get('form').trigger('submit')
  expect(parkingRequest).toHaveBeenCalledTimes(1)
  expect(view.get('[role="alert"]').text()).toContain('posterior')
})

it('reinicia la página al buscar y limpiar filtros y muestra el estado vacío', async () => {
  vi.mocked(parkingRequest).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 })
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#history-plate').setValue('NONE')
  await view.get('#history-size').setValue('10')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('No hay estancias')
  expect(view.find('nav').exists()).toBe(false)
  await view.findAll('button').find(b => b.text() === 'Limpiar filtros')!.trigger('click')
  await flushPromises()
  const params = new URLSearchParams(vi.mocked(parkingRequest).mock.lastCall![0]!.split('?')[1])
  expect(params.get('plate')).toBe('')
  expect(params.get('page')).toBe('1')
  expect(params.get('pageSize')).toBe('20')
})

it('permite reintentar una consulta fallida y refresca tras nuevas operaciones', async () => {
  vi.mocked(parkingRequest).mockRejectedValueOnce(new Error('Sin conexión.')).mockResolvedValue(page)
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Sin conexión.')
  await view.findAll('button').find(b => b.text() === 'Reintentar historial')!.trigger('click')
  await flushPromises()
  await view.setProps({ revision: 1 })
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledTimes(3)
  expect(view.find('table').exists()).toBe(true)
})

it('repite la consulta si ocurre una entrada mientras se carga el historial', async () => {
  let resolveFirst!: (value: typeof page) => void
  vi.mocked(parkingRequest).mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    .mockResolvedValueOnce({ ...page, total: 22 })
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await view.setProps({ revision: 1 })
  expect(parkingRequest).toHaveBeenCalledTimes(1)
  resolveFirst(page)
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledTimes(2)
  expect(view.text()).toContain('de 22 estancias')
})

it('exporta filtros aplicados sin la página ni cambios pendientes del formulario', async () => {
  vi.mocked(parkingRequest).mockResolvedValue(page)
  const view = mount(HistoryPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#history-plate').setValue('ABC')
  await view.get('#history-status').setValue('EXITED')
  await view.get('form').trigger('submit')
  await flushPromises()
  await view.get('#history-plate').setValue('DRAFT')
  await view.findAll('button').find(b => b.text() === 'Descargar historial CSV')!.trigger('click')
  await flushPromises()
  const params = new URLSearchParams(vi.mocked(downloadCsv).mock.lastCall![0].split('?')[1])
  expect(params.get('plate')).toBe('ABC')
  expect(params.get('status')).toBe('EXITED')
  expect(params.has('page')).toBe(false)
  expect(params.has('pageSize')).toBe(false)
})
