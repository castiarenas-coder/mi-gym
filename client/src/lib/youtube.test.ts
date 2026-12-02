import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('cargarApiYoutube', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    delete window.YT
    document.head.querySelectorAll('script[src*="youtube.com"]').forEach(s => s.remove())
  })
  afterEach(() => { vi.useRealTimers() })

  it('rechaza a los 15 s, quita el script y permite reintentar', async () => {
    const { cargarApiYoutube } = await import('./youtube')
    const p = cargarApiYoutube()
    const rechazo = expect(p).rejects.toThrow()
    expect(document.head.querySelectorAll('script[src*="youtube.com"]')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(15_000)
    await rechazo
    expect(document.head.querySelectorAll('script[src*="youtube.com"]')).toHaveLength(0)
    // Un reintento vuelve a insertar el script y puede resolverse.
    const q = cargarApiYoutube()
    expect(document.head.querySelectorAll('script[src*="youtube.com"]')).toHaveLength(1)
    window.YT = { Player: class {} as never }
    window.onYouTubeIframeAPIReady?.()
    await expect(q).resolves.toBe(window.YT)
  })

  it('no rechaza si la API llega a tiempo', async () => {
    const { cargarApiYoutube } = await import('./youtube')
    const p = cargarApiYoutube()
    await vi.advanceTimersByTimeAsync(5_000)
    window.YT = { Player: class {} as never }
    window.onYouTubeIframeAPIReady?.()
    await expect(p).resolves.toBe(window.YT)
    await vi.advanceTimersByTimeAsync(20_000)
  })
})
