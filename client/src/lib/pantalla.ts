import { puente } from './nativo'

let candado: WakeLockSentinel | null = null
// Los pedidos al navegador se encadenan: así el último mantenerPantalla() manda aunque un pedido tarde.
let cola: Promise<void> = Promise.resolve()

async function aplicar(on: boolean): Promise<void> {
  try {
    if (on) {
      if (candado || typeof navigator === 'undefined' || !navigator.wakeLock) return
      const c = await navigator.wakeLock.request('screen')
      // El navegador lo suelta solo (p. ej. pestaña oculta): hay que poder volver a pedirlo.
      c.addEventListener('release', () => {
        if (candado === c) candado = null
      })
      candado = c
    } else if (candado) {
      const c = candado
      candado = null
      await c.release()
    }
  } catch {
    // Sin wake lock (o el navegador lo negó): la pantalla se apaga sola, no es grave.
  }
}

/** Mantiene la pantalla encendida (Android: bandera de la ventana vía puente; PC: Wake Lock del navegador). */
export function mantenerPantalla(encendida: boolean): Promise<void> {
  const p = puente()
  if (p) {
    p.pantallaEncendida(encendida)
    return Promise.resolve()
  }
  cola = cola.then(() => aplicar(encendida))
  return cola
}
