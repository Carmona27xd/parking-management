export interface Session { username: string; role: string }
let csrf: { headerName: string; token: string } | undefined
export function resetCsrf(): void { csrf = undefined }

export async function csrfHeaders(): Promise<Record<string, string>> {
  if (!csrf) {
    const response = await fetch('/api/auth/csrf')
    if (!response.ok) throw new Error('No se pudo iniciar la sesión segura.')
    csrf = await response.json()
  }
  return { [csrf!.headerName]: csrf!.token }
}

export async function accountRequest<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    if (response.status === 401) {
      resetCsrf()
      window.dispatchEvent(new Event('session-expired'))
      throw new Error('La sesión terminó. Inicia sesión nuevamente.')
    }
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.detail ?? problem?.message ?? 'No se pudo completar la solicitud.')
  }
  return response.json()
}

export async function currentSession(): Promise<Session | undefined> {
  const response = await fetch('/api/auth/me')
  if (response.status === 401) return undefined
  if (!response.ok) throw new Error('No se pudo consultar la sesión.')
  return response.json()
}

export async function login(username: string, password: string): Promise<void> {
  const response = await fetch('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...await csrfHeaders() },
    body: new URLSearchParams({ username, password }).toString(),
  })
  csrf = undefined
  if (!response.ok) throw new Error(response.status === 401 ? 'Usuario o contraseña incorrectos.' : 'No se pudo iniciar sesión.')
}

export async function logout(): Promise<void> {
  const response = await fetch('/api/auth/logout', { method: 'POST', headers: await csrfHeaders() })
  csrf = undefined
  if (!response.ok) throw new Error('No se pudo cerrar sesión.')
}
