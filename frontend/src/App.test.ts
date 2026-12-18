// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.vue'

vi.mock('./auth', () => ({ csrfHeaders: vi.fn().mockResolvedValue({}) }))
vi.mock('./CashPanel.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./HistoryPanel.vue', () => ({ default: { template: '<div />' } }))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const empty = { capacity: 12, hourlyRate: 25, active: [], recent: [] }
const active = { id: 1, plate: 'ABC123', enteredAt: '2026-11-21T15:00:00Z' }
const exited = { ...active, exitedAt: '2026-11-21T15:30:00Z', amount: 25 }

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

it('registra una entrada y una salida y actualiza el panel', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json(empty))
    .mockResolvedValueOnce(Response.json(active, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ ...empty, active: [active] }))
    .mockResolvedValueOnce(Response.json({ stayId: 1, plate: active.plate, hourlyRate: 25, billedHours: 1, amount: 25 }))
    .mockResolvedValueOnce(Response.json({ stay: exited, receipt: { id: 1, stayId: 1, shiftId: 1, username: 'operator', plate: active.plate, enteredAt: active.enteredAt, paidAt: exited.exitedAt, hourlyRate: 25, method: 'CASH', amount: 25, received: 50, change: 25 } }))
    .mockResolvedValueOnce(Response.json({ ...empty, recent: [exited] }))

  const view = mount(App, { attachTo: document.body })
  await flushPromises()
  expect(view.text()).toContain('0 / 12')

  expect(view.get('#plate').isVisible()).toBe(false)
  await view.get('[data-section="entry"]').trigger('click')
  expect(view.get('#plate').isVisible()).toBe(true)
  await view.get('#plate').setValue('ABC-123')
  await view.get('#brand').setValue('Nissan')
  await view.get('#model').setValue('Versa')
  await view.get('#color').setValue('Azul')
  await view.get('form').trigger('submit')
  await flushPromises()

  expect(view.text()).toContain('1 / 12')
  expect(view.get('.notice').text()).toContain('Entrada registrada para ABC123')

  await view.get('.back').trigger('click')
  await view.get('[data-section="active"]').trigger('click')
  expect(view.get('#plate').isVisible()).toBe(false)
  await view.get('button[aria-label="Registrar salida de ABC123"]').trigger('click')
  await flushPromises()
  await view.get('#received').setValue(50)
  await view.get('.checkout-panel form').trigger('submit')
  await flushPromises()

  expect(view.text()).toContain('0 / 12')
  expect(view.get('.notice').text()).toContain('Salida de ABC123 registrada')
  expect(view.get('tbody').text()).toContain('ABC123')
  expect(view.get('tbody').text()).toContain('25.00')
})

it('muestra el conflicto y conserva la placa para corregirla', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json(empty))
    .mockResolvedValueOnce(Response.json({ detail: 'La placa ya está dentro.' }, { status: 409 }))

  const view = mount(App)
  await flushPromises()
  const input = view.get<HTMLInputElement>('#plate')
  await input.setValue('ABC-123')
  await view.get('form').trigger('submit')
  await flushPromises()

  expect(view.get('[role="alert"]').text()).toContain('La placa ya está dentro.')
  expect(input.element.value).toBe('ABC-123')
})
