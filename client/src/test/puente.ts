import { vi } from 'vitest'
import type { Disponibilidad, EstadoNativo } from '../lib/nativo'

export const ESTADO_QUIETO: EstadoNativo = {
  fase: 'inactiva', id: null, cuenta: null, segundos: 0, distancia_m: 0, ritmo_actual_s_km: null, ritmo_promedio_s_km: null,
  intervalo: null, progreso_objetivo: null, gps: 'bueno',
}

/** Instala un `window.RumboNativo` falso: `datos` se puede cambiar durante el test; el resto son espías. */
export function instalarPuente(inicial: { disponible?: Partial<Disponibilidad>; estado?: Partial<EstadoNativo>; terminar?: string; iniciar?: string } = {}) {
  const datos = {
    disponible: { gps: true, permiso: 'concedido', ...inicial.disponible } as Disponibilidad,
    estado: { ...ESTADO_QUIETO, ...inicial.estado } as EstadoNativo,
    terminar: inicial.terminar ?? '',
    iniciar: inicial.iniciar ?? 'ok',
  }
  const espias = {
    pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pausar: vi.fn(), reanudar: vi.fn(),
    iniciarCarrera: vi.fn(() => datos.iniciar), terminar: vi.fn(() => datos.terminar), pantallaEncendida: vi.fn(),
  }
  window.RumboNativo = {
    ...espias,
    disponible: () => JSON.stringify(datos.disponible),
    estado: () => JSON.stringify(datos.estado),
  }
  return { datos, ...espias }
}
