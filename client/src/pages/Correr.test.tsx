import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CarreraItem, ConfigCarrera, PlanCarrera, ResumenCarreras } from '../api/tipos'
import { EVENTO_NATIVO } from '../lib/nativo'
import { instalarApi, verApp } from '../test/utils'
import { instalarPuente } from '../test/puente'

const ITEMS: CarreraItem[] = [
  { id: 7, inicio: '2026-11-25T10:00:00.000Z', duracion_s: 1500, distancia_m: 5000, ritmo_s_km: 300, titulo: 'Carrera libre', modo: 'libre' },
  { id: 6, inicio: '2026-11-22T10:00:00.000Z', duracion_s: 900, distancia_m: 2500, ritmo_s_km: 360, titulo: 'Empezar a correr · S1 D2', modo: 'plan' },
]

const RESUMEN: ResumenCarreras = {
  semanas: [], esta_semana: { distancia_m: 7500, carreras: 2 }, total: 2,
  records: { mejor_5k: null, mejor_10k: null, mas_larga: null },
}

const dias = (n: number) => Array.from({ length: n }, (_, i) => ({ numero: i, semana: Math.floor(i / 3) + 1, dia: (i % 3) + 1, titulo: `Día ${i + 1}`, duracion_s: 1200 }))
const PLANES: PlanCarrera[] = [
  { id: 'empezar', nombre: 'Empezar a correr', descripcion: '8 semanas', semanas: 8, dias_por_semana: 3, completados: [0], siguiente: 1, dias: dias(24) },
  { id: 'cinco', nombre: 'Primeros 5 km', descripcion: '6 semanas', semanas: 6, dias_por_semana: 3, completados: [], siguiente: 0, dias: dias(18) },
  { id: 'diez', nombre: '10 km', descripcion: '8 semanas', semanas: 8, dias_por_semana: 3, completados: [], siguiente: 0, dias: dias(24) },
]

const CONFIG: ConfigCarrera = { id: 'u1', persona: 'p1', modo: 'libre', objetivo: null, plan_id: null, plan_dia: null, intervalos: null, titulo: 'Carrera libre' }

function api(limite = 3) {
  return instalarApi((metodo, url) => {
    if (url.pathname === '/api/carreras/resumen') return RESUMEN
    if (url.pathname === '/api/carreras/planes') return PLANES
    if (url.pathname === '/api/carreras/iniciar' && metodo === 'POST') return CONFIG
    if (url.pathname === '/api/carreras/importar' && metodo === 'POST') return { importadas: [], descartadas: [] }
    if (url.pathname === '/api/carreras') return { total: 2, limit: limite, offset: 0, items: ITEMS }
    return undefined
  })
}

afterEach(() => { delete window.RumboNativo })

const llamadasA = (llamadas: { metodo: string; ruta: string }[], metodo: string, ruta: string) => llamadas.filter(l => l.metodo === metodo && l.ruta.startsWith(ruta))

describe('Correr', () => {
  it('en la PC no ofrece Empezar y muestra el historial', async () => {
    api()
    verApp('/correr')
    expect(await screen.findByText('Para registrar una carrera usá la app de Rumbo Fit en el celular.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Empezar' })).not.toBeInTheDocument()
    expect(await screen.findByText('Carrera libre')).toBeInTheDocument()
    expect(screen.getByText('7,50 km')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ver historial/ })).toHaveAttribute('href', '/correr/historial')
  })

  it('abrir Correr no pide permisos y trae lo terminado desde la notificación', async () => {
    const { llamadas } = api()
    const p = instalarPuente({ disponible: { permiso: 'pendiente' } })
    verApp('/correr')
    expect(await screen.findByRole('button', { name: 'Empezar' })).toBeInTheDocument()
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/carreras/importar')).toHaveLength(1))
    expect(p.pedirPermisos).not.toHaveBeenCalled()
  })

  it('si hay una carrera corriendo, abre la pantalla en curso', async () => {
    api()
    instalarPuente({ estado: { fase: 'corriendo', id: 'u1', segundos: 30 } })
    verApp('/correr')
    expect(await screen.findByText('Ritmo actual')).toBeInTheDocument()
  })

  it('Empezar la primera vez explica y después pide el permiso', async () => {
    const { llamadas } = api()
    const p = instalarPuente({ disponible: { permiso: 'pendiente' } })
    p.iniciarCarrera.mockImplementation(() => { p.datos.estado = { ...p.datos.estado, fase: 'cuenta_regresiva', cuenta: 3, id: 'u1' }; return 'ok' })
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Empezar' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/Para medir tu carrera, Rumbo Fit usa el GPS del celular mientras corrés, también con la pantalla apagada\. El recorrido queda guardado en tu equipo\./)).toBeInTheDocument()
    expect(p.pedirPermisos).not.toHaveBeenCalled()
    await u.click(within(dialogo).getByRole('button', { name: 'Continuar' }))
    expect(p.pedirPermisos).toHaveBeenCalledTimes(1)
    p.datos.disponible = { gps: true, permiso: 'concedido' }
    act(() => { window.dispatchEvent(new CustomEvent(EVENTO_NATIVO, { detail: 'permisos' })) })
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(1))
    await waitFor(() => expect(p.iniciarCarrera).toHaveBeenCalledWith(JSON.stringify(CONFIG)))
    expect(await screen.findByText('Preparate')).toBeInTheDocument()
  })

  it('un evento listo no reabre la explicación del permiso', async () => {
    const { llamadas } = api()
    const p = instalarPuente({ disponible: { permiso: 'pendiente' } })
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Empezar' }))
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Continuar' }))
    act(() => { window.dispatchEvent(new CustomEvent(EVENTO_NATIVO, { detail: 'listo' })) })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(0)
    expect(p.pedirPermisos).toHaveBeenCalledTimes(1)
  })

  it('sin ubicación precisa no empieza y ofrece los ajustes', async () => {
    const { llamadas } = api()
    const p = instalarPuente({ disponible: { permiso: 'aproximada' } })
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Empezar' }))
    expect(await screen.findByText('Rumbo Fit necesita la ubicación precisa para medir la distancia. Activala en los ajustes de la app.')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Abrir ajustes' }))
    expect(p.abrirAjustes).toHaveBeenCalledTimes(1)
    expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(0)
  })

  it('con el GPS apagado ofrece activarlo', async () => {
    const { llamadas } = api()
    const p = instalarPuente({ disponible: { gps: false } })
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Empezar' }))
    expect(await screen.findByText('Activá la ubicación del celular para registrar la carrera.')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Activar ubicación' }))
    expect(p.abrirAjustesUbicacion).toHaveBeenCalledTimes(1)
    expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(0)
  })

  it('elegir Plan muestra el día que sigue y lo manda al iniciar', async () => {
    const { llamadas } = api()
    const p = instalarPuente()
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Plan' }))
    expect(await screen.findByText('Sigue: Semana 1, día 2')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Empezar' }))
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(1))
    expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')[0]).toMatchObject({ body: { modo: 'plan', plan_id: 'empezar', plan_dia: 1 } })
    await waitFor(() => expect(p.iniciarCarrera).toHaveBeenCalled())
  })

  it('elegir Objetivo manda la distancia elegida', async () => {
    const { llamadas } = api()
    instalarPuente()
    const u = userEvent.setup()
    verApp('/correr')
    await u.click(await screen.findByRole('button', { name: 'Objetivo' }))
    await u.click(screen.getByRole('button', { name: '10 km' }))
    await u.click(screen.getByRole('button', { name: 'Empezar' }))
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')).toHaveLength(1))
    expect(llamadasA(llamadas, 'POST', '/api/carreras/iniciar')[0]).toMatchObject({ body: { modo: 'objetivo', objetivo: { tipo: 'distancia', valor: 10000 } } })
  })
})

describe('Historial de carreras', () => {
  it('lista las carreras con distancia, tiempo y ritmo', async () => {
    api(50)
    verApp('/correr/historial')
    const fila = (await screen.findByText('Carrera libre')).closest('a')!
    expect(fila).toHaveAttribute('href', '/correr/7')
    expect(within(fila).getByText(/5,00 km/)).toBeInTheDocument()
    expect(within(fila).getByText(/25:00/)).toBeInTheDocument()
    expect(within(fila).getByText(/5:00 \/km/)).toBeInTheDocument()
  })
})
