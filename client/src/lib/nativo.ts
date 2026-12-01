import { useEffect, useState } from 'react'
import type { ConfigCarrera } from '../api/tipos'

// Puente con la app Android (window.RumboNativo). Todas las llamadas del WebView son síncronas y devuelven texto.
// En la PC o en el navegador no existe: puente() es null y la sección Correr no ofrece "Empezar".

export type Disponibilidad = { gps: boolean; permiso: 'concedido' | 'aproximada' | 'pendiente' | 'denegado' }

export type FaseNativa = 'inactiva' | 'cuenta_regresiva' | 'corriendo' | 'pausada' | 'terminada'

export type EstadoNativo = {
  fase: FaseNativa
  id: string | null
  /** 3, 2 o 1 solo durante la cuenta regresiva. */
  cuenta: number | null
  segundos: number
  distancia_m: number
  ritmo_actual_s_km: number | null
  ritmo_promedio_s_km: number | null
  /** `indice` empieza en 1; es null tras el último intervalo o sin plan con intervalos. */
  intervalo: { indice: number; total: number; tipo: 'caminar' | 'correr' | 'suave' | 'rapido'; restante_s: number } | null
  progreso_objetivo: number | null
  gps: 'bueno' | 'buscando'
}

export interface Puente {
  disponible(): Disponibilidad
  pedirPermisos(): void
  abrirAjustes(): void
  abrirAjustesUbicacion(): void
  iniciar(c: ConfigCarrera): 'ok' | 'sin_permiso' | 'sin_gps' | 'ya_hay_una' | 'error'
  pausar(): void
  reanudar(): void
  /** Id de la carrera guardada, o null si no había ninguna (p. ej. durante la cuenta regresiva). */
  terminar(): string | null
  estado(): EstadoNativo
  /** Mantiene (o suelta) la pantalla encendida, p. ej. mientras suena una clase. */
  pantallaEncendida(encendida: boolean): void
}

interface Nativo {
  disponible(): string
  pedirPermisos(): void
  abrirAjustes(): void
  abrirAjustesUbicacion(): void
  iniciarCarrera(json: string): string
  pausar(): void
  reanudar(): void
  terminar(): string
  estado(): string
  pantallaEncendida(encendida: boolean): void
}

declare global {
  interface Window { RumboNativo?: Nativo }
}

/** Evento de window con `detail` 'permisos' (volvió el diálogo) o 'listo' (el puente apareció tras cargar la página). */
export const EVENTO_NATIVO = 'rumbo-nativo'

const ESTADO_INACTIVO: EstadoNativo = {
  fase: 'inactiva', id: null, cuenta: null, segundos: 0, distancia_m: 0, ritmo_actual_s_km: null, ritmo_promedio_s_km: null,
  intervalo: null, progreso_objetivo: null, gps: 'buscando',
}
const SIN_DATOS: Disponibilidad = { gps: false, permiso: 'pendiente' }
const RESPUESTAS_INICIAR = ['ok', 'sin_permiso', 'sin_gps', 'ya_hay_una']

/** El puente a veces devuelve texto vacío o roto (p. ej. si el servicio todavía no arrancó): se toma como estado vacío, sin tirar. */
function leerJson<T>(texto: string, vacio: T): T {
  try {
    const v: unknown = JSON.parse(texto)
    return v !== null && typeof v === 'object' ? { ...vacio, ...(v as object) } : vacio
  } catch {
    return vacio
  }
}

/** Lee el puente cada vez que se llama: en WebViews viejos aparece recién después de cargar la página. */
export function puente(): Puente | null {
  const n = typeof window === 'undefined' ? undefined : window.RumboNativo
  if (!n) return null
  return {
    disponible: () => leerJson(n.disponible(), SIN_DATOS),
    pedirPermisos: () => n.pedirPermisos(),
    abrirAjustes: () => n.abrirAjustes(),
    abrirAjustesUbicacion: () => n.abrirAjustesUbicacion(),
    iniciar: c => {
      const r = n.iniciarCarrera(JSON.stringify(c))
      return RESPUESTAS_INICIAR.includes(r) ? (r as ReturnType<Puente['iniciar']>) : 'error'
    },
    pausar: () => n.pausar(),
    reanudar: () => n.reanudar(),
    terminar: () => {
      const t = n.terminar()
      if (!t) return null
      try {
        const id = (JSON.parse(t) as { id?: unknown }).id
        return typeof id === 'string' && id !== '' ? id : null
      } catch {
        return null
      }
    },
    estado: () => leerJson(n.estado(), ESTADO_INACTIVO),
    pantallaEncendida: e => n.pantallaEncendida(e),
  }
}

/** El puente como estado de React: se vuelve a detectar con cada evento `rumbo-nativo` (detail 'permisos' o 'listo'). */
export function usePuente(): Puente | null {
  const [p, setP] = useState<Puente | null>(() => puente())
  useEffect(() => {
    const alvolver = () => setP(puente())
    window.addEventListener(EVENTO_NATIVO, alvolver)
    alvolver()
    return () => window.removeEventListener(EVENTO_NATIVO, alvolver)
  }, [])
  return p
}
