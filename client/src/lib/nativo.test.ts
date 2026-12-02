import { act, renderHook } from '@testing-library/react'
import { EVENTO_NATIVO, puente, usePuente } from './nativo'
import type { ConfigCarrera } from '../api/tipos'

const config: ConfigCarrera = { id: 'abc', persona: 'p', modo: 'libre', objetivo: null, plan_id: null, plan_dia: null, intervalos: null, titulo: 'Carrera libre' }

afterEach(() => { delete window.RumboNativo })

describe('puente nativo', () => {
  it('es null sin window.RumboNativo', () => {
    expect(puente()).toBeNull()
  })

  it('estado() parsea el JSON y iniciar() manda la configuración como texto', () => {
    const estado = { fase: 'corriendo', id: 'abc', cuenta: null, segundos: 10, distancia_m: 30, ritmo_actual_s_km: null, ritmo_promedio_s_km: 300, intervalo: null, progreso_objetivo: null, gps: 'bueno' }
    const iniciarCarrera = vi.fn(() => 'ok')
    window.RumboNativo = {
      disponible: () => JSON.stringify({ gps: true, permiso: 'concedido' }),
      pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pantallaEncendida: vi.fn(),
      iniciarCarrera, pausar: vi.fn(), reanudar: vi.fn(), terminar: () => '', estado: () => JSON.stringify(estado),
    }
    const p = puente()!
    expect(p.estado()).toEqual(estado)
    expect(p.disponible()).toEqual({ gps: true, permiso: 'concedido' })
    expect(p.iniciar(config)).toBe('ok')
    expect(iniciarCarrera).toHaveBeenCalledWith(JSON.stringify(config))
  })

  it('terminar() devuelve el id, o null con texto vacío', () => {
    const base = { disponible: () => '{}', pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pantallaEncendida: vi.fn(), iniciarCarrera: () => 'ok', pausar: vi.fn(), reanudar: vi.fn(), estado: () => '{}' }
    window.RumboNativo = { ...base, terminar: () => JSON.stringify({ id: 'xyz' }) }
    expect(puente()!.terminar()).toBe('xyz')
    window.RumboNativo = { ...base, terminar: () => '' }
    expect(puente()!.terminar()).toBeNull()
  })

  it('con texto vacío o roto, disponible() y estado() no tiran: dan un estado inactivo', () => {
    window.RumboNativo = { disponible: () => '', pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pantallaEncendida: vi.fn(), iniciarCarrera: () => 'ok', pausar: vi.fn(), reanudar: vi.fn(), terminar: () => '', estado: () => '' }
    const p = puente()!
    expect(p.estado().fase).toBe('inactiva')
    expect(p.disponible()).toEqual({ gps: false, permiso: 'pendiente' })
    window.RumboNativo = { ...window.RumboNativo, estado: () => '{roto', disponible: () => 'nada' }
    expect(puente()!.estado().fase).toBe('inactiva')
    expect(puente()!.disponible().gps).toBe(false)
  })

  it('iniciar() con un valor inesperado da error', () => {
    const base = { disponible: () => '{}', pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pantallaEncendida: vi.fn(), pausar: vi.fn(), reanudar: vi.fn(), terminar: () => '', estado: () => '{}' }
    window.RumboNativo = { ...base, iniciarCarrera: () => '' }
    expect(puente()!.iniciar(config)).toBe('error')
    window.RumboNativo = { ...base, iniciarCarrera: () => 'ya_hay_una' }
    expect(puente()!.iniciar(config)).toBe('ya_hay_una')
  })

  it('el evento nativo tiene nombre fijo', () => {
    expect(EVENTO_NATIVO).toBe('rumbo-nativo')
  })
})

describe('usePuente', () => {
  it('vuelve a detectar el puente cuando llega el evento nativo', () => {
    const { result } = renderHook(() => usePuente())
    expect(result.current).toBeNull()
    window.RumboNativo = { disponible: () => '{}', pedirPermisos: vi.fn(), abrirAjustes: vi.fn(), abrirAjustesUbicacion: vi.fn(), pantallaEncendida: vi.fn(), iniciarCarrera: () => 'ok', pausar: vi.fn(), reanudar: vi.fn(), terminar: () => '', estado: () => '{}' }
    act(() => { window.dispatchEvent(new CustomEvent(EVENTO_NATIVO, { detail: 'listo' })) })
    expect(result.current).not.toBeNull()
  })
})
