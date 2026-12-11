import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllGlobals())

it('renueva el token CSRF después de autenticar y al cerrar sesión', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ headerName: 'X-CSRF-TOKEN', token: 'before-login' }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json({ headerName: 'X-CSRF-TOKEN', token: 'after-login' }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(Response.json({ headerName: 'X-CSRF-TOKEN', token: 'after-logout' }))
  vi.stubGlobal('fetch', fetchMock)
  const { login, logout, csrfHeaders } = await import('./auth')
  await login('admin', 'example-password')
  expect(fetchMock.mock.calls[1]![1].headers['X-CSRF-TOKEN']).toBe('before-login')
  await logout()
  expect(fetchMock.mock.calls[3]![1].headers['X-CSRF-TOKEN']).toBe('after-login')
  expect(await csrfHeaders()).toEqual({ 'X-CSRF-TOKEN': 'after-logout' })
})

it('trata el 401 como sesión ausente y distingue un fallo del servidor', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 500 })))
  const { currentSession } = await import('./auth')
  expect(await currentSession()).toBeUndefined()
  await expect(currentSession()).rejects.toThrow('No se pudo consultar la sesión.')
})

it('muestra un error genérico de credenciales sin revelar si existe el usuario', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ headerName: 'X-CSRF-TOKEN', token: 'token' }))
    .mockResolvedValueOnce(new Response(null, { status: 401 })))
  const { login } = await import('./auth')
  await expect(login('missing', 'wrong-password')).rejects.toThrow('Usuario o contraseña incorrectos.')
})
