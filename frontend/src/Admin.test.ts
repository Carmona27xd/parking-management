// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.vue'
import { accountRequest } from './admin'

vi.mock('./auth', () => ({ csrfHeaders: vi.fn().mockResolvedValue({}) }))
vi.mock('./CashPanel.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./HistoryPanel.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./RevenuePanel.vue', () => ({ default: { template: '<div data-testid="revenue-panel" />' } }))
vi.mock('./ShiftReportPanel.vue', () => ({ default: { template: '<div data-testid="shift-report-panel" />' } }))
vi.mock('./admin', () => ({ accountRequest: vi.fn() }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ capacity: 12, hourlyRate: 25, active: [], recent: [] })))
})

it('muestra administración y auditoría al administrador y permite crear operadores', async () => {
  vi.mocked(accountRequest).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    .mockResolvedValueOnce({ id: 2 })
    .mockResolvedValueOnce([{ id: 2, username: 'operator', role: 'OPERATOR' }])
    .mockResolvedValueOnce([{ id: 1, occurred_at: '2026-12-10T12:00:00Z', actor: 'admin', action: 'USER_CREATED', target_user_id: 2 }])
  const view = mount(App, { props: { user: { username: 'admin', roles: ['ADMIN'] } } })
  await flushPromises()
  expect(view.find('[data-testid="revenue-panel"]').exists()).toBe(true)
  expect(view.find('[data-testid="shift-report-panel"]').exists()).toBe(true)
  await view.get('#new-user').setValue('operator')
  await view.get('#new-password').setValue('operator-password')
  view.get('#new-user').element.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(accountRequest).toHaveBeenCalledWith('/admin/users', { username: 'operator', password: 'operator-password', role: 'OPERATOR' })
  expect(view.text()).toContain('Usuario creado')
  expect(view.get<HTMLInputElement>('#new-password').element.value).toBe('')
})

it.each(['OPERATOR', 'MANAGER'])('oculta administración al rol %s', async role => {
  const view = mount(App, { props: { user: { username: 'operator', roles: [role] } } })
  await flushPromises()
  expect(view.find('#new-user').exists()).toBe(false)
  expect(view.find('#capacity').exists()).toBe(false)
  expect(accountRequest).not.toHaveBeenCalled()
  expect(view.find('#plate').exists()).toBe(true)
  expect(view.find('[data-testid="revenue-panel"]').exists()).toBe(role === 'MANAGER')
  expect(view.find('[data-testid="shift-report-panel"]').exists()).toBe(role === 'MANAGER')
})

it('actualiza el resumen y muestra los valores del cambio en auditoría al guardar configuración', async () => {
  const initial = { capacity: 12, hourlyRate: 25, active: [], recent: [] }
  const updated = { ...initial, capacity: 20, hourlyRate: 35.5 }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(initial)).mockResolvedValueOnce(Response.json(updated)))
  vi.mocked(accountRequest).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    .mockResolvedValueOnce({ capacity: 20, hourlyRate: 35.5 }).mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 1, occurred_at: '2026-12-11T12:00:00Z', actor: 'admin', action: 'CONFIG_UPDATED', target_config_id: true,
      previous_config: JSON.stringify({ capacity: 12, hourlyRate: 25 }), new_config: JSON.stringify({ capacity: 20, hourlyRate: 35.5 }) }])
  const view = mount(App, { props: { user: { username: 'admin', roles: ['ADMIN'] } } })
  await flushPromises()
  await view.get('#capacity').setValue(20)
  await view.get('#hourly-rate').setValue(35.5)
  view.get('#capacity').element.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
  expect(view.get('.summary').text()).toContain('0 / 20')
  expect(view.get('.summary').text()).toContain('35.50')
  expect(view.text()).toContain('Configuración actualizada')
  expect(view.text()).toContain('12 lugares')
  expect(view.text()).toContain('20 lugares')
})
