// Reproductor embebido de YouTube (IFrame Player API). El script se inserta una sola vez.

interface JugadorYT {
  getCurrentTime(): number
  getIframe(): HTMLIFrameElement
  destroy(): void
}
interface ApiYT {
  Player: new (el: HTMLElement, opciones: Record<string, unknown>) => JugadorYT
}

declare global {
  interface Window { YT?: ApiYT; onYouTubeIframeAPIReady?: () => void }
}

export interface Reproductor { tiempoActual(): number; destruir(): void }
export interface EventosReproductor { onEstado(estado: number): void; onError(codigo: number): void }

const URL_API = 'https://www.youtube.com/iframe_api'
const TIEMPO_MAXIMO_MS = 15_000
let carga: Promise<ApiYT> | null = null

export function cargarApiYoutube(): Promise<ApiYT> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (carga) return carga
  carga = new Promise<ApiYT>((resolver, rechazar) => {
    const anterior = window.onYouTubeIframeAPIReady
    const s = document.createElement('script')
    const reloj = setTimeout(() => { carga = null; s.remove(); rechazar(new Error('YouTube tardó demasiado en cargar')) }, TIEMPO_MAXIMO_MS)
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(reloj)
      anterior?.()
      if (window.YT?.Player) resolver(window.YT)
      else { carga = null; rechazar(new Error('YouTube no cargó')) }
    }
    s.src = URL_API
    s.async = true
    s.onerror = () => { clearTimeout(reloj); carga = null; s.remove(); rechazar(new Error('No se pudo cargar YouTube')) }
    document.head.appendChild(s)
  })
  return carga
}

/** Crea el reproductor dentro de `elemento` (que YouTube reemplaza por el iframe). */
export function crearReproductor(elemento: HTMLElement, videoId: string, ev: EventosReproductor): Reproductor {
  const YT = window.YT
  if (!YT) throw new Error('La API de YouTube no está cargada')
  const j = new YT.Player(elemento, {
    videoId,
    host: 'https://www.youtube-nocookie.com',
    width: '100%',
    height: '100%',
    playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
    events: {
      onStateChange: (e: { data: number }) => ev.onEstado(e.data),
      onError: (e: { data: number }) => ev.onError(e.data),
    },
  })
  return {
    tiempoActual: () => { try { return j.getCurrentTime() } catch { return 0 } },
    destruir: () => { try { j.destroy() } catch { /* ya no estaba */ } },
  }
}
