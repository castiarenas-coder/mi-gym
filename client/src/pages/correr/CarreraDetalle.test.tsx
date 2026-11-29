import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CarreraDetalle as Detalle } from '../../api/tipos'
import { instalarApi, verApp } from '../../test/utils'

const DETALLE: Detalle = {
  id: 7, inicio: '2026-11-25T10:00:00.000Z', fin: '2026-11-25T10:25:00.000Z', duracion_s: 1500, distancia_m: 5000, ritmo_s_km: 300,
  titulo: 'Carrera libre', modo: 'libre', nota: 'Con calor', objetivo: null, plan_id: null, plan_dia: null,
  parciales: [{ km: 1, distancia_m: 1000, duracion_s: 310 }, { km: 2, distancia_m: 1000, duracion_s: 295 }, { km: 3, distancia_m: 30, duracion_s: 9 }],
  recorrido: [[[-34.6, -58.4], [-34.61, -58.41], [-34.62, -58.4]]],
  records: [{ tipo: '5k', valor: 1450, anterior: 1500 }, { tipo: 'larga', valor: 5000, anterior: null }],
}

function api() {
  return instalarApi((metodo, url) => {
    if (url.pathname === '/api/carreras/7' && metodo === 'GET') return DETALLE
    if (url.pathname === '/api/carreras/7' && metodo === 'PATCH') return DETALLE
    if (url.pathname === '/api/carreras/7' && metodo === 'DELETE') return { ok: true }
    if (url.pathname === '/api/carreras') return { total: 0, limit: 50, offset: 0, items: [] }
    return undefined
  })
}

describe('CarreraDetalle', () => {
  it('muestra el gráfico de ritmo por km, el recorrido y el récord', async () => {
    api()
    verApp('/correr/7')
    expect(await screen.findByRole('heading', { name: 'Carrera libre' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Ritmo por kilómetro/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Recorrido de la carrera' })).toBeInTheDocument()
    expect(screen.getByText('¡Récord! Mejor 5 km: 24:10')).toBeInTheDocument()
    expect(screen.getByText(/Tu carrera más larga/)).toBeInTheDocument()
    expect(screen.getByText('25:00')).toBeInTheDocument()
    expect(screen.getByText('5,00 km')).toBeInTheDocument()
  })

  it('guarda la nota', async () => {
    const { llamadas } = api()
    const u = userEvent.setup()
    verApp('/correr/7')
    const nota = await screen.findByLabelText('Nota')
    expect(nota).toHaveValue('Con calor')
    await u.clear(nota)
    await u.type(nota, 'Fresquito')
    await u.click(screen.getByRole('button', { name: 'Guardar nota' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'PATCH' && l.ruta === '/api/carreras/7')).toBe(true))
    expect(llamadas.find(l => l.metodo === 'PATCH')!.body).toEqual({ nota: 'Fresquito' })
  })

  it('borrar una carrera pide confirmación', async () => {
    const { llamadas } = api()
    const u = userEvent.setup()
    verApp('/correr/7')
    await u.click(await screen.findByRole('button', { name: 'Borrar carrera' }))
    expect(llamadas.some(l => l.metodo === 'DELETE')).toBe(false)
    const dialogo = await screen.findByRole('dialog')
    await u.click(within(dialogo).getByRole('button', { name: 'Borrar' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'DELETE' && l.ruta === '/api/carreras/7')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Historial de carreras' })).toBeInTheDocument()
  })

  it('una carrera que no existe lo dice', async () => {
    instalarApi(() => undefined)
    verApp('/correr/99')
    expect(await screen.findByText('No encontramos esa carrera.')).toBeInTheDocument()
  })
})
