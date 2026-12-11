// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ConfigPanel from './ConfigPanel.vue'
import { accountRequest } from './admin'

vi.mock('./admin', () => ({ accountRequest: vi.fn() }))
enableAutoUnmount(afterEach)
beforeEach(() => vi.resetAllMocks())

it('guarda capacidad y tarifa y notifica al panel para actualizar ocupación y auditoría', async () => {
  vi.mocked(accountRequest).mockResolvedValue({ capacity: 20, hourlyRate: 35.5 })
  const view = mount(ConfigPanel, { props: { capacity: 12, hourlyRate: 25 } })
  await view.get('#capacity').setValue(20)
  await view.get('#hourly-rate').setValue(35.5)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(accountRequest).toHaveBeenCalledWith('/admin/config', { capacity: 20, hourlyRate: 35.5 })
  expect(view.emitted('saved')).toHaveLength(1)
  expect(view.get('[role="status"]').text()).toBe('Configuración guardada.')
})

it('conserva los datos para corregirlos cuando la capacidad es inferior a la ocupación', async () => {
  vi.mocked(accountRequest).mockRejectedValue(new Error('La capacidad no puede ser menor que los vehículos dentro (5).'))
  const view = mount(ConfigPanel, { props: { capacity: 12, hourlyRate: 25 } })
  await view.get('#capacity').setValue(4)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('vehículos dentro (5)')
  expect(view.get<HTMLInputElement>('#capacity').element.value).toBe('4')
  expect(view.emitted('saved')).toBeUndefined()
})

it.each([[0, 25], [1.5, 25], [12, 0], [12, 1.001]])('rechaza valores inválidos %s / %s sin enviarlos', async (capacity, hourlyRate) => {
  const view = mount(ConfigPanel, { props: { capacity: 12, hourlyRate: 25 } })
  await view.get('#capacity').setValue(capacity)
  await view.get('#hourly-rate').setValue(hourlyRate)
  await view.get('form').trigger('submit')
  expect(accountRequest).not.toHaveBeenCalled()
  expect(view.find('[role="alert"]').exists()).toBe(true)
})
