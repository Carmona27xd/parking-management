import { csrfHeaders } from './auth'

export async function parkingRequest<T>(path = '', body?: object): Promise<T> {
  const response = await fetch('/api/parking' + path, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event('session-expired'))
      throw new Error('La sesión terminó. Inicia sesión nuevamente.')
    }
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.detail ?? 'No se pudo completar la solicitud. Intenta de nuevo.')
  }
  return response.json()
}
