// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.vue'
import { accountRequest } from './admin'

vi.mock('./auth', () => ({ csrfHeaders: vi.fn().mockResolvedValue({}) }))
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
  expect(accountRequest).not.toHaveBeenCalled()
  expect(view.find('#plate').exists()).toBe(true)
})
