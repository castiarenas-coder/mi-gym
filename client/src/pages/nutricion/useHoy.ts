import { useEffect, useState } from 'react'
import { hoyLocal } from '../../lib/formato'

/**
 * La fecha local de hoy como estado: si pasa la medianoche con la app abierta, al volver (foco, pestaña
 * visible) o en el chequeo de cada minuto pasa al día nuevo.
 */
export function useHoy(): string {
  const [hoy, setHoy] = useState(hoyLocal)
  useEffect(() => {
    const revisar = () => setHoy(hoyLocal())
    document.addEventListener('visibilitychange', revisar)
    window.addEventListener('focus', revisar)
    const reloj = setInterval(revisar, 60_000)
    return () => { document.removeEventListener('visibilitychange', revisar); window.removeEventListener('focus', revisar); clearInterval(reloj) }
  }, [])
  return hoy
}
