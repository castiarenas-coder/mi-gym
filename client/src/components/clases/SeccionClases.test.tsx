import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { conProveedores, instalarApi } from '../../test/utils'
import type { CategoriaVista, RespuestaClases } from '../../api/tipos'
import { SeccionClases } from './SeccionClases'

const cat = (extra: Partial<CategoriaVista>): CategoriaVista => ({
  ref: 'rumbo:c1', origen: 'rumbo', id: 'c1', nombre: 'Movilidad', pro: false, bloqueada: false, cantidad: 1,
  clases: [{ origen: 'rumbo', id: 'k1', titulo: 'Cadera suelta', youtube_id: 'aaaaaaaaaaa', minutos: 12 }], ...extra,
})
const BASE: RespuestaClases = {
  sin_conexion: false, admin: false,
  categorias: [
    cat({}),
    cat({ ref: 'rumbo:c2', id: 'c2', nombre: 'Yoga Pro', pro: true, bloqueada: true, cantidad: 4, clases: [] }),
    cat({ ref: 'propia:p1', origen: 'propia', id: 'p1', nombre: 'Mis favoritas', cantidad: 1,
      clases: [{ origen: 'propia', id: 'm1', titulo: 'Rutina mía', youtube_id: 'bbbbbbbbbbb', minutos: null }] }),
  ],
}

function montar(datos: RespuestaClases = BASE) {
  const r = instalarApi((metodo, url) => {
    const p = url.pathname
    if (p === '/api/clases' && metodo === 'GET') return datos
    if (p.startsWith('/api/clases/youtube/')) return { titulo: 'Título de YouTube' }
    if (metodo === 'POST' || metodo === 'PATCH' || metodo === 'DELETE') return { id: 'nuevo' }
    return undefined
  })
  conProveedores(<SeccionClases />)
  return r
}

const bloqueDe = (nombre: string) => screen.getByText(nombre).closest('[data-categoria]') as HTMLElement

describe('SeccionClases', () => {
  it('lista categorías con cantidad y la marca Rumbo/Mía', async () => {
    montar()
    expect(await screen.findByText('Movilidad')).toBeInTheDocument()
    expect(screen.getByText('Yoga Pro')).toBeInTheDocument()
    expect(screen.getByText('4 clases')).toBeInTheDocument()
    expect(screen.getByText('Cadera suelta')).toBeInTheDocument()
    expect(screen.getAllByText('Rumbo').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Mía').length).toBeGreaterThan(0)
  })

  it('cada clase es un enlace a /clase/<origen>/<id>', async () => {
    montar()
    const a = await screen.findByRole('link', { name: /Cadera suelta/ })
    expect(a).toHaveAttribute('href', '/clase/rumbo/k1')
    expect(screen.getByRole('link', { name: /Rutina mía/ })).toHaveAttribute('href', '/clase/propia/m1')
  })

  it('categoría bloqueada muestra "Disponible con el plan Pro" y no muestra Agregar', async () => {
    montar()
    await screen.findByText('Yoga Pro')
    expect(within(bloqueDe('Yoga Pro')).getByText('Disponible con el plan Pro')).toBeInTheDocument()
    expect(within(bloqueDe('Yoga Pro')).queryByText('+ Agregar clase')).toBeNull()
    expect(within(bloqueDe('Movilidad')).getByText('+ Agregar clase')).toBeInTheDocument()
  })

  it('al pegar un link válido completa el título con /api/clases/youtube/:id', async () => {
    const r = montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    await userEvent.type(screen.getByLabelText('Link de YouTube'), 'https://youtu.be/dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Título de YouTube'))
    expect(r.llamadas.some(l => l.ruta === '/api/clases/youtube/dQw4w9WgXcQ')).toBe(true)
  })

  it('link inválido muestra "Ese link no es de un video de YouTube" y no envía', async () => {
    const r = montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    await userEvent.type(screen.getByLabelText('Link de YouTube'), 'https://ejemplo.com/video')
    expect(screen.getByText('Ese link no es de un video de YouTube')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Título'), 'Algo')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(r.llamadas.some(l => l.metodo === 'POST')).toBe(false)
  })

  it('guarda una clase en la categoría de Rumbo con categoria_ref rumbo:<id>', async () => {
    const r = montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    await userEvent.type(screen.getByLabelText('Link de YouTube'), 'https://youtu.be/dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Título de YouTube'))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(r.llamadas.find(l => l.metodo === 'POST')).toBeTruthy())
    const p = r.llamadas.find(l => l.metodo === 'POST')!
    expect(p.ruta).toBe('/api/clases/mias/clases')
    expect(p.body).toMatchObject({ categoria_ref: 'rumbo:c1', link: 'https://youtu.be/dQw4w9WgXcQ', titulo: 'Título de YouTube' })
  })

  it('"Buscar en YouTube" es un enlace target=_blank a urlBusqueda(nombre de la categoría)', async () => {
    montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    const a = screen.getByRole('link', { name: 'Buscar en YouTube' })
    expect(a).toHaveAttribute('target', '_blank')
    expect(a).toHaveAttribute('href', 'https://www.youtube.com/results?search_query=Movilidad')
  })

  it('+ Nueva categoría crea con POST /clases/mias/categorias', async () => {
    const r = montar()
    await screen.findByText('Movilidad')
    await userEvent.click(screen.getByText('+ Nueva categoría'))
    await userEvent.type(screen.getByLabelText('Nombre de la categoría'), 'Estiramientos')
    await userEvent.click(screen.getByRole('button', { name: 'Crear' }))
    await waitFor(() => expect(r.llamadas.find(l => l.metodo === 'POST')).toBeTruthy())
    const p = r.llamadas.find(l => l.metodo === 'POST')!
    expect(p.ruta).toBe('/api/clases/mias/categorias')
    expect(p.body).toEqual({ nombre: 'Estiramientos' })
  })

  it('borrar una clase propia pide confirmación', async () => {
    const r = montar()
    await userEvent.click(await screen.findByRole('button', { name: 'Borrar Rutina mía' }))
    expect(r.llamadas.some(l => l.metodo === 'DELETE')).toBe(false)
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(r.llamadas.some(l => l.metodo === 'DELETE' && l.ruta === '/api/clases/mias/clases/m1')).toBe(true))
  })

  it('miniatura con onError muestra el cuadro de respaldo', async () => {
    montar()
    await screen.findByText('Cadera suelta')
    const sel = 'img[src="https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg"]'
    const img = document.querySelector(sel) as HTMLImageElement
    expect(img).toBeTruthy()
    fireEvent.error(img)
    expect(document.querySelector(sel)).toBeNull()
    expect(document.querySelector('.clase__miniatura--respaldo')).toBeTruthy()
  })

  it('sin_conexion muestra aviso y la lista guardada', async () => {
    montar({ ...BASE, sin_conexion: true })
    expect(await screen.findByText(/Sin conexión/)).toBeInTheDocument()
    expect(screen.getByText('Cadera suelta')).toBeInTheDocument()
  })

  it('"Editar clases de Rumbo" aparece solo con admin true', async () => {
    montar()
    await screen.findByText('Movilidad')
    expect(screen.queryByText('Editar clases de Rumbo')).toBeNull()
  })

  it('"Editar clases de Rumbo" enlaza a /clases/editar con admin true', async () => {
    montar({ ...BASE, admin: true })
    expect(await screen.findByRole('link', { name: 'Editar clases de Rumbo' })).toHaveAttribute('href', '/clases/editar')
  })

  it('minutos fuera de 1 a 240 muestra aviso y no envía', async () => {
    const r = montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    await userEvent.type(screen.getByLabelText('Link de YouTube'), 'https://youtu.be/dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Título de YouTube'))
    await userEvent.type(screen.getByLabelText('Minutos (opcional)'), '999')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByText('Los minutos deben ser entre 1 y 240')).toBeInTheDocument()
    expect(r.llamadas.some(l => l.metodo === 'POST')).toBe(false)
  })

  it('Escape cierra el formulario de clase', async () => {
    montar()
    await screen.findByText('Movilidad')
    await userEvent.click(within(bloqueDe('Movilidad')).getByText('+ Agregar clase'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
