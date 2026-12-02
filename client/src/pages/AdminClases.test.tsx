import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { conProveedores, instalarApi } from '../test/utils'
import type { CategoriaVista, RespuestaClases } from '../api/tipos'
import { App } from '../App'

const cat = (extra: Partial<CategoriaVista>): CategoriaVista => ({
  ref: 'rumbo:c1', origen: 'rumbo', id: 'c1', nombre: 'Movilidad', pro: false, bloqueada: false, cantidad: 2,
  clases: [
    { origen: 'rumbo', id: 'k1', titulo: 'Cadera suelta', youtube_id: 'aaaaaaaaaaa', minutos: 12 },
    { origen: 'rumbo', id: 'k2', titulo: 'Hombros libres', youtube_id: 'ccccccccccc', minutos: 8 },
    { origen: 'rumbo', id: 'k3', titulo: 'Cuello flojo', youtube_id: 'eeeeeeeeeee', minutos: 5 },
  ], ...extra,
})
const BASE: RespuestaClases = {
  sin_conexion: false, admin: true,
  categorias: [
    cat({}),
    cat({ ref: 'rumbo:c2', id: 'c2', nombre: 'Yoga', pro: true, cantidad: 0, clases: [] }),
    cat({ ref: 'rumbo:c3', id: 'c3', nombre: 'Cardio', cantidad: 0, clases: [] }),
    cat({ ref: 'propia:p1', origen: 'propia', id: 'p1', nombre: 'Mis favoritas', cantidad: 1,
      clases: [{ origen: 'propia', id: 'm1', titulo: 'Rutina mía', youtube_id: 'bbbbbbbbbbb', minutos: null }] }),
  ],
}

function montar(datos: RespuestaClases = BASE, escritura?: () => Response | unknown) {
  const r = instalarApi((metodo, url) => {
    const p = url.pathname
    if (p === '/api/clases' && metodo === 'GET') return datos
    if (p.startsWith('/api/clases/youtube/')) return { titulo: 'Título de YouTube' }
    if (p.startsWith('/api/clases/rumbo/')) return escritura ? escritura() : { id: 'x' }
    return undefined
  })
  conProveedores(<App />, '/clases/editar')
  return r
}

const bloqueDe = (nombre: string) => screen.getByText(nombre).closest('[data-categoria]') as HTMLElement

describe('AdminClases', () => {
  it('sin admin redirige', async () => {
    const { llamadas } = montar({ ...BASE, admin: false })
    expect(await screen.findByRole('heading', { name: 'Entrenar' })).toBeInTheDocument()
    expect(screen.queryByText('Editar clases de Rumbo')).not.toBeInTheDocument()
    expect(llamadas.some(l => l.ruta.startsWith('/api/clases/rumbo'))).toBe(false)
  })

  it('lista solo las categorías de Rumbo', async () => {
    montar()
    expect(await screen.findByText('Movilidad')).toBeInTheDocument()
    expect(screen.getByText('Yoga')).toBeInTheDocument()
    expect(screen.queryByText('Mis favoritas')).not.toBeInTheDocument()
    expect(screen.queryByText('Rutina mía')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Editar clases de Rumbo' })).toBeInTheDocument()
  })

  it('crear categoría Pro manda POST con pro true', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Movilidad')
    await u.click(screen.getByRole('button', { name: '+ Nueva categoría' }))
    await u.type(screen.getByLabelText('Nombre de la categoría'), 'Pilates')
    const form = screen.getByLabelText('Nombre de la categoría').closest('form') as HTMLElement
    await u.click(within(form).getByLabelText('Pro'))
    await u.click(screen.getByRole('button', { name: 'Crear' }))
    await waitFor(() => expect(llamadas.find(l => l.metodo === 'POST')?.body).toEqual({ nombre: 'Pilates', pro: true }))
    expect(llamadas.find(l => l.metodo === 'POST')?.ruta).toBe('/api/clases/rumbo/categorias')
  })

  const patches = (llamadas: { metodo: string; ruta: string; body: unknown }[]) =>
    llamadas.filter(l => l.metodo === 'PATCH').map(l => [l.ruta, (l.body as { orden: number }).orden])

  it('subir reordena la lista con PATCH', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: 'Subir categoría Yoga' }))
    await waitFor(() => expect(patches(llamadas)).toHaveLength(3))
    expect(patches(llamadas)).toEqual([
      ['/api/clases/rumbo/categorias/c2', 0], ['/api/clases/rumbo/categorias/c1', 1], ['/api/clases/rumbo/categorias/c3', 2],
    ])
  })

  it('bajar reordena la lista con PATCH', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Movilidad')).getByRole('button', { name: 'Bajar categoría Movilidad' }))
    await waitFor(() => expect(patches(llamadas)).toHaveLength(3))
    expect(patches(llamadas)).toEqual([
      ['/api/clases/rumbo/categorias/c2', 0], ['/api/clases/rumbo/categorias/c1', 1], ['/api/clases/rumbo/categorias/c3', 2],
    ])
  })

  it('subir un video renumera los videos de su categoría', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Hombros libres')
    await u.click(screen.getByRole('button', { name: 'Subir Hombros libres' }))
    await waitFor(() => expect(patches(llamadas)).toHaveLength(3))
    expect(patches(llamadas)).toEqual([
      ['/api/clases/rumbo/videos/k2', 0], ['/api/clases/rumbo/videos/k1', 1], ['/api/clases/rumbo/videos/k3', 2],
    ])
  })

  it('bajar un video renumera los videos de su categoría', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Hombros libres')
    await u.click(screen.getByRole('button', { name: 'Bajar Hombros libres' }))
    await waitFor(() => expect(patches(llamadas)).toHaveLength(3))
    expect(patches(llamadas)).toEqual([
      ['/api/clases/rumbo/videos/k1', 0], ['/api/clases/rumbo/videos/k3', 1], ['/api/clases/rumbo/videos/k2', 2],
    ])
  })

  it('el interruptor Pro de una categoría manda PATCH con pro', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Movilidad')
    await u.click(within(bloqueDe('Movilidad')).getByLabelText('Pro'))
    await waitFor(() => expect(llamadas.find(l => l.metodo === 'PATCH')).toMatchObject({ ruta: '/api/clases/rumbo/categorias/c1', body: { pro: true } }))
  })

  it('borrar categoría pide confirmación con el texto', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: 'Borrar categoría Yoga' }))
    expect(screen.getByText('Se borra con sus clases para todos los usuarios')).toBeInTheDocument()
    expect(llamadas.some(l => l.metodo === 'DELETE')).toBe(false)
    await u.click(screen.getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(llamadas.find(l => l.metodo === 'DELETE')?.ruta).toBe('/api/clases/rumbo/categorias/c2'))
  })

  it('borrar con respuesta 204 cierra el diálogo sin error', async () => {
    const u = userEvent.setup()
    montar(BASE, () => new Response(null, { status: 204 }))
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: 'Borrar categoría Yoga' }))
    await u.click(screen.getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(screen.queryByText('¿Borrar esta categoría?')).not.toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('agregar video con link inválido no envía', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: '+ Agregar clase' }))
    await u.type(screen.getByLabelText('Link de YouTube'), 'https://ejemplo.com/x')
    await u.type(screen.getByLabelText('Título'), 'Algo')
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(llamadas.some(l => l.metodo === 'POST')).toBe(false)
  })

  it('agregar video válido manda POST a /videos', async () => {
    const u = userEvent.setup()
    const { llamadas } = montar()
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: '+ Agregar clase' }))
    await u.type(screen.getByLabelText('Link de YouTube'), 'https://youtu.be/ddddddddddd')
    await u.clear(screen.getByLabelText('Título'))
    await u.type(screen.getByLabelText('Título'), 'Saludo al sol')
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas.find(l => l.metodo === 'POST')?.body).toEqual({ categoria_id: 'c2', link: 'https://youtu.be/ddddddddddd', titulo: 'Saludo al sol', minutos: null }))
  })

  it('403 muestra "Solo la cuenta de Rumbo Fit puede cambiar estas clases"', async () => {
    const u = userEvent.setup()
    montar(BASE, () => new Response(JSON.stringify({ error: 'Solo la cuenta de Rumbo Fit puede cambiar estas clases' }), { status: 403 }))
    await screen.findByText('Yoga')
    await u.click(within(bloqueDe('Yoga')).getByRole('button', { name: 'Borrar categoría Yoga' }))
    await u.click(screen.getByRole('button', { name: 'Eliminar' }))
    expect(await screen.findByText('Solo la cuenta de Rumbo Fit puede cambiar estas clases')).toBeInTheDocument()
  })
})
