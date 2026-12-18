export async function downloadCsv(path: string, filename: string): Promise<void> {
  const response = await fetch('/api' + path)
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event('session-expired'))
      throw new Error('La sesión terminó. Inicia sesión nuevamente.')
    }
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.detail ?? 'No se pudo descargar el CSV.')
  }
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv'))
    throw new Error('El servidor no devolvió un archivo CSV.')
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url; link.download = filename
  document.body.appendChild(link)
  try { link.click() } finally {
    link.remove()
    // Keep the URL alive until the browser starts the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
