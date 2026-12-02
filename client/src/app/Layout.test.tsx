import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { NOMBRE_APP } from '../lib/marca'
import { PERSONA_YO, instalarApi, verApp } from '../test/utils'
import { SECCIONES } from './rutas'

function api() {
  return instalarApi((metodo, url) => {
    const p = url.pathname
    if (p === '/api/personas' && metodo === 'GET') return [PERSONA_YO]
    if (p === '/api/progreso/resumen') return { semanas: [], esta_semana: { sesiones: 0, volumen_kg: 0 }, racha: { actual: 0, mejor: 0 }, total_sesiones: 0, volumen_total_kg: 0, records: [], ultima_sesion: null, sesion_activa: null }
    return undefined
  })
}

describe('Layout: navegación', () => {
  it('tiene una sola navegación Secciones con los enlaces de cada sección', async () => {
    api()
    verApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Secciones' })
    expect(screen.getAllByRole('navigation', { name: 'Secciones' })).toHaveLength(1)
    const enlaces = within(nav).getAllByRole('link')
    expect(enlaces.map(a => a.textContent)).toEqual(SECCIONES.map(s => s.etiqueta))
  })

  it('ofrece cambiar de persona y ajustes', async () => {
    api()
    verApp('/')
    expect(await screen.findByRole('button', { name: `Cambiar de persona (${PERSONA_YO.nombre})` })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ajustes' })).toBeInTheDocument()
  })

  it('el nombre de la app aparece una sola vez', async () => {
    api()
    verApp('/')
    await screen.findByRole('navigation', { name: 'Secciones' })
    expect(within(screen.getByRole('banner')).getAllByText(NOMBRE_APP)).toHaveLength(1)
    expect(document.querySelectorAll('.marca__nombre')).toHaveLength(1)
  })
})

function celular(esMovil: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: esMovil && q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))
}

describe('Layout: barra del celular y hoja "Más"', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('en el celular la barra muestra Inicio, Entrenar, Nutrición, Progreso y Más', async () => {
    celular(true)
    api()
    verApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Secciones' })
    expect(within(nav).getAllByRole('link').map(a => a.textContent)).toEqual(['Inicio', 'Entrenar', 'Nutrición', 'Progreso'])
    expect(within(nav).getByRole('button', { name: 'Más' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('"Más" abre una hoja con Ejercicios, Rutinas, Correr y Ajustes, y Escape la cierra', async () => {
    celular(true)
    api()
    verApp('/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Más' }))
    const hoja = screen.getByRole('dialog', { name: 'Más' })
    expect(within(hoja).getAllByRole('link').map(a => a.textContent)).toEqual(['Ejercicios', 'Rutinas', 'Correr', 'Ajustes'])
    expect(screen.getByRole('button', { name: 'Más' })).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Más' })).not.toBeInTheDocument()
  })

  it('elegir un enlace de la hoja la cierra', async () => {
    celular(true)
    api()
    verApp('/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Más' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Más' })).getByRole('link', { name: 'Rutinas' }))
    expect(screen.queryByRole('dialog', { name: 'Más' })).not.toBeInTheDocument()
  })

  it('"Más" queda activo cuando la ruta es de una sección de la hoja y no en las demás', async () => {
    celular(true)
    api()
    const { unmount } = verApp('/rutinas/3')
    expect(await screen.findByRole('button', { name: 'Más' })).toHaveAttribute('aria-current', 'page')
    unmount()
    verApp('/progreso')
    expect(await screen.findByRole('button', { name: 'Más' })).not.toHaveAttribute('aria-current')
  })

  it('en la PC la barra lateral muestra las 7 y no hay botón Más', async () => {
    celular(false)
    api()
    verApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Secciones' })
    expect(within(nav).getAllByRole('link')).toHaveLength(7)
    expect(screen.queryByRole('button', { name: 'Más' })).not.toBeInTheDocument()
  })
})
