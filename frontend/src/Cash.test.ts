// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CashPanel from './CashPanel.vue'
import CheckoutPanel from './CheckoutPanel.vue'
import ReceiptPanel from './ReceiptPanel.vue'
import { parkingRequest } from './api'
import type { Receipt } from './cash'

vi.mock('./api', () => ({ parkingRequest: vi.fn() }))
enableAutoUnmount(afterEach)
beforeEach(() => vi.resetAllMocks())
const shift = { id: 1, username: 'operator', openedAt: '2026-12-11T12:00:00Z', openingCash: 100, closedAt: null,
  countedCash: null, paymentCount: 2, cashTotal: 25, cardTotal: 25, expectedCash: 125, difference: null }
const quote = { stayId: 1, plate: 'ABC123', amount: 25, hourlyRate: 25, billedHours: 1 }
const receipt: Receipt = { brand: null, model: null, color: null, id: 1, stayId: 1, shiftId: 1, username: 'operator', plate: 'ABC123', enteredAt: shift.openedAt,
  paidAt: shift.openedAt, hourlyRate: 25, method: 'CASH', amount: 25, received: 50, change: 25 }

it('abre caja con fondo inicial y muestra los totales por método', async () => {
  vi.mocked(parkingRequest).mockResolvedValueOnce({ active: null, recent: [] })
    .mockResolvedValueOnce(shift).mockResolvedValueOnce({ active: shift, recent: [] })
  const view = mount(CashPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#opening-cash').setValue(100)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledWith('/cash/shifts', { openingCash: 100 })
  expect(view.text()).toContain('Efectivo esperado: $125.00')
  expect(view.text()).toContain('Tarjeta: $25.00')
  expect(view.emitted('changed')).toHaveLength(1)
})

it('cierra con efectivo contado y muestra la diferencia', async () => {
  const closed = { ...shift, closedAt: shift.openedAt, countedCash: 120, difference: -5 }
  vi.mocked(parkingRequest).mockResolvedValueOnce({ active: shift, recent: [] })
    .mockResolvedValueOnce(closed).mockResolvedValueOnce({ active: null, recent: [closed] })
  const view = mount(CashPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#counted-cash').setValue(120)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledWith('/cash/shifts/1/close', { countedCash: 120 })
  expect(view.get('[role="status"]').text()).toContain('-$5.00')
})

it('conserva el turno si el cierre falla', async () => {
  vi.mocked(parkingRequest).mockResolvedValueOnce({ active: shift, recent: [] }).mockRejectedValueOnce(new Error('No se pudo cerrar.'))
  const view = mount(CashPanel, { props: { revision: 0 } })
  await flushPromises()
  await view.get('#counted-cash').setValue(120)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.find('#counted-cash').exists()).toBe(true)
  expect(view.get('[role="alert"]').text()).toContain('No se pudo cerrar.')
})

it('cobra efectivo con cambio y emite el comprobante', async () => {
  const checkout = { stay: { id: 1, plate: 'ABC123', amount: 25 }, receipt }
  vi.mocked(parkingRequest).mockResolvedValueOnce(quote).mockResolvedValueOnce(checkout)
  const view = mount(CheckoutPanel, { props: { stayId: 1 } })
  await flushPromises()
  await view.get('#received').setValue(50)
  expect(view.text()).toContain('Cambio: $25.00')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledWith('/stays/1/exit', { method: 'CASH', received: 50, expectedAmount: 25 })
  expect(view.emitted('completed')?.[0]).toEqual([checkout])
})

it('registra tarjeta por el importe exacto', async () => {
  vi.mocked(parkingRequest).mockResolvedValueOnce(quote).mockResolvedValueOnce({ stay: {}, receipt })
  const view = mount(CheckoutPanel, { props: { stayId: 1 } })
  await flushPromises()
  await view.get('#payment-method').setValue('CARD')
  expect(view.find('#received').exists()).toBe(false)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(parkingRequest).toHaveBeenCalledWith('/stays/1/exit', { method: 'CARD', received: 25, expectedAmount: 25 })
})

it('permite actualizar el importe si cambió antes de pagar', async () => {
  vi.mocked(parkingRequest).mockResolvedValueOnce(quote).mockRejectedValueOnce(new Error('El importe cambió.'))
    .mockResolvedValueOnce({ ...quote, amount: 50, billedHours: 2 })
  const view = mount(CheckoutPanel, { props: { stayId: 1 } })
  await flushPromises()
  await view.get('#received').setValue(50)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.emitted('completed')).toBeUndefined()
  expect(view.get('[role="alert"]').text()).toContain('El importe cambió.')
  await view.findAll('button').find(b => b.text() === 'Actualizar importe')!.trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Total: $50.00')
})

it('imprime el comprobante con folio, responsable, pago y cambio', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {})
  const view = mount(ReceiptPanel, { props: { receipt } })
  expect(view.text()).toContain('Comprobante de pago #1')
  expect(view.text()).toContain('operator')
  expect(view.text()).toContain('Recibido: $50.00')
  await view.get('button').trigger('click')
  expect(print).toHaveBeenCalledOnce()
  print.mockRestore()
})
