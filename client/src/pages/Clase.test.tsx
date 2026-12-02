import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { CategoriaVista, RespuestaClases } from '../api/tipos'
import { instalarApi, verApp } from '../test/utils'

interface Callbacks { onEstado(e: number): void; onError(c: number): void }
const fake = vi.hoisted(() => ({
  cb: null as null | { onEstado(e: number): void; onError(c: number): void },
  destruir: vi.fn(),
  fallar: false,
}))

vi.mock('../lib/youtube', () => ({
  cargarApiYoutube: vi.fn(() => (fake.fallar ? Promise.reject(new Error('sin red')) : Promise.resolve({}))),
  crearReproductor: vi.fn((_el: HTMLElement, _id: string, cb: Callbacks) => {
    fake.cb = cb
    return { tiempoActual: () => 0, destruir: fake.destruir }
  }),
}))
vi.mock('../lib/pantalla', () => ({ mantenerPantalla: vi.fn(() => Promise.resolve()) }))

import { mantenerPantalla } from '../lib/pantalla'

const cat = (extra: Partial<CategoriaVista>): CategoriaVista => ({
  ref: 'rumbo:yoga', origen: 'rumbo', id: 'yoga', nombre: 'Yoga', pro: false, bloqueada: false, cantidad: 1, clases: [], ...extra,
})
const CLASE = { origen: 'rumbo' as const, id: 'c1', titulo: 'Yoga suave', youtube_id: 'abcdefghijk', minutos: 20 }
const SIN_MIN = { origen: 'propia' as const, id: 'p1', titulo: 'Mi clase', youtube_id: 'lmnopqrstuv', minutos: null }

function api(categorias: CategoriaVista[]) {
  const r: RespuestaClases = { sin_conexion: false, admin: false, categorias }
  return instalarApi((metodo, url) => {
    if (url.pathname === '/api/clases' && metodo === 'GET') return r
    if (url.pathname === '/api/clases/terminar' && metodo === 'POST') return new Response(JSON.stringify({ sesion_id: 9 }), { status: 201, headers: { 'Content-Type': 'application/json' } })
    return undefined
  })
}
const base = () => api([cat({ clases: [CLASE] }), cat({ ref: 'propia:mis', origen: 'propia', id: 'mis', nombre: 'Mis clases', clases: [SIN_MIN] })])
const posts = (l: { metodo: string; ruta: string; body: unknown }[]) => l.filter(x => x.metodo === 'POST' && x.ruta === '/api/clases/terminar')
const emitir = (e: number) => act(() => { fake.cb!.onEstado(e) })

beforeEach(() => {
  vi.useRealTimers()
  fake.cb = null
  fake.fallar = false
  fake.destruir.mockClear()
  vi.mocked(mantenerPantalla).mockClear()
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

async function abrir(ruta = '/clase/rumbo/c1') {
  const r = verApp(ruta)
  await waitFor(() => expect(fake.cb).not.toBeNull())
  return r
}

async function reproducir(segundos: number) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  await emitir(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(segundos * 1000) })
  vi.useRealTimers()
}

describe('Clase', () => {
  it('guarda solo al terminar el video con los segundos reproducidos', async () => {
    const { llamadas } = base()
    await abrir()
    await reproducir(75)
    await emitir(0)
    expect(await screen.findByText('Terminaste')).toBeInTheDocument()
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toEqual({ origen: 'rumbo', id: 'c1', titulo: 'Yoga suave', segundos: 75 })
  })

  it('Terminé la clase con 30 s pide confirmar y con confirmación guarda', async () => {
    const { llamadas } = base()
    await abrir()
    await reproducir(30)
    await userEvent.click(screen.getByRole('button', { name: 'Terminé la clase' }))
    expect(screen.getByText('¿Guardar igual?')).toBeInTheDocument()
    expect(posts(llamadas)).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toMatchObject({ segundos: 30 })
    expect(await screen.findByText('Terminaste')).toBeInTheDocument()
  })

  it('el video termina a los 20 s: no guarda solo, pregunta y con confirmación guarda', async () => {
    const { llamadas } = base()
    await abrir()
    await reproducir(20)
    await emitir(0)
    expect(await screen.findByText('¿Guardar igual?')).toBeInTheDocument()
    expect(posts(llamadas)).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toMatchObject({ segundos: 20 })
  })

  it('Terminé la clase con 60 s o más guarda sin preguntar', async () => {
    const { llamadas } = base()
    await abrir()
    await reproducir(60)
    await userEvent.click(screen.getByRole('button', { name: 'Terminé la clase' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(screen.queryByText('¿Guardar igual?')).toBeNull()
  })

  it('Volver no guarda', async () => {
    const { llamadas } = base()
    await abrir()
    await reproducir(120)
    await userEvent.click(screen.getByRole('button', { name: 'Volver' }))
    expect(posts(llamadas)).toHaveLength(0)
  })

  it('error 150 muestra Abrir en YouTube y luego ¿La hiciste? → guarda minutos*60', async () => {
    const { llamadas } = base()
    await abrir()
    act(() => { fake.cb!.onError(150) })
    expect(await screen.findByText('Este video no se puede ver dentro de la app')).toBeInTheDocument()
    const enlace = screen.getByRole('link', { name: 'Abrir en YouTube' })
    expect(enlace).toHaveAttribute('href', 'https://www.youtube.com/watch?v=abcdefghijk')
    expect(enlace).toHaveAttribute('target', '_blank')
    await userEvent.click(enlace)
    expect(await screen.findByText('¿La hiciste?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sí' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toEqual({ origen: 'rumbo', id: 'c1', titulo: 'Yoga suave', segundos: 1200 })
  })

  it('error sin minutos pide minutos', async () => {
    const { llamadas } = base()
    await abrir('/clase/propia/p1')
    act(() => { fake.cb!.onError(101) })
    await userEvent.click(await screen.findByRole('link', { name: 'Abrir en YouTube' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sí' }))
    const campo = await screen.findByRole('textbox', { name: /minutos/i })
    await userEvent.type(campo, '300')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('entre 1 y 240')
    expect(posts(llamadas)).toHaveLength(0)
    await userEvent.clear(campo)
    await userEvent.type(campo, '25')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toEqual({ origen: 'propia', id: 'p1', titulo: 'Mi clase', segundos: 1500 })
  })

  it('sin internet muestra el aviso', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    base()
    verApp('/clase/rumbo/c1')
    expect(await screen.findByText('Necesitás internet para ver esta clase')).toBeInTheDocument()
    expect(fake.cb).toBeNull()
  })

  it('si falla la carga del script muestra el aviso de internet', async () => {
    fake.fallar = true
    base()
    verApp('/clase/rumbo/c1')
    expect(await screen.findByText('Necesitás internet para ver esta clase')).toBeInTheDocument()
  })

  it('mantenerPantalla true al reproducir y false al pausar/desmontar', async () => {
    base()
    const { unmount } = await abrir()
    await emitir(1)
    expect(mantenerPantalla).toHaveBeenLastCalledWith(true)
    await emitir(2)
    expect(mantenerPantalla).toHaveBeenLastCalledWith(false)
    await emitir(1)
    expect(mantenerPantalla).toHaveBeenLastCalledWith(true)
    unmount()
    expect(mantenerPantalla).toHaveBeenLastCalledWith(false)
    expect(fake.destruir).toHaveBeenCalled()
  })

  it('clase bloqueada o inexistente → No encontramos esa clase', async () => {
    api([cat({ bloqueada: true, pro: true, clases: [] })])
    verApp('/clase/rumbo/c1')
    expect(await screen.findByText('No encontramos esa clase')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument()
  })
})
