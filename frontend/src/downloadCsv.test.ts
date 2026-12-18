// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { downloadCsv } from './downloadCsv'
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('descarga el contenido CSV sin volver a formatear importes y libera el enlace', async () => {
  vi.useFakeTimers()
  const fetchMock = vi.fn().mockResolvedValue(new Response('\ufeff"Importe"\r\n"25.30"\r\n', { headers: { 'Content-Type': 'text/csv;charset=UTF-8' } }))
  vi.stubGlobal('fetch', fetchMock)
  const create = vi.fn().mockReturnValue('blob:csv')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await downloadCsv('/parking/history.csv?plate=ABC', 'historial.csv')
  expect(fetchMock).toHaveBeenCalledWith('/api/parking/history.csv?plate=ABC')
  const downloaded = create.mock.calls[0]![0] as Blob
  expect(await downloaded.text()).toContain('"25.30"')
  expect(click).toHaveBeenCalledOnce()
  expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('historial.csv')
  expect(document.querySelector('a[download]')).toBeNull()
  expect(revoke).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revoke).toHaveBeenCalledWith('blob:csv')
})

it('notifica una sesión vencida y no crea una descarga', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
  const expired = vi.fn()
  window.addEventListener('session-expired', expired)
  try {
    await expect(downloadCsv('/reports/revenue.csv', 'ingresos.csv')).rejects.toThrow('La sesión terminó.')
    expect(expired).toHaveBeenCalledOnce()
  } finally { window.removeEventListener('session-expired', expired) }
})

it('muestra el error del servidor sin guardar un archivo JSON', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Rango inválido.' }, { status: 400 })))
  await expect(downloadCsv('/reports/shifts.csv', 'cierres.csv')).rejects.toThrow('Rango inválido.')
})

it('rechaza respuestas HTML aunque su estado sea 200', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Login</html>', { headers: { 'Content-Type': 'text/html' } })))
  await expect(downloadCsv('/parking/history.csv', 'historial.csv')).rejects.toThrow('no devolvió un archivo CSV')
})
