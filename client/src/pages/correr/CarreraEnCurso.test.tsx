import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { instalarApi, PERSONA_ANA, PERSONA_YO, verApp } from '../../test/utils'
import { instalarPuente } from '../../test/puente'

const DETALLE = {
  id: 7, inicio: '2026-11-25T10:00:00.000Z', fin: '2026-11-25T10:25:00.000Z', duracion_s: 1500, distancia_m: 5000, ritmo_s_km: 300,
  titulo: 'Carrera libre', modo: 'libre', nota: null, objetivo: null, plan_id: null, plan_dia: null, parciales: [], recorrido: [], records: [],
}

function api(importar: unknown) {
  return instalarApi((metodo, url) => {
    if (url.pathname === '/api/personas') return [PERSONA_YO, PERSONA_ANA]
    if (url.pathname === '/api/carreras/importar' && metodo === 'POST') return importar
    if (url.pathname === '/api/carreras/7') return DETALLE
    if (url.pathname === '/api/carreras/resumen') return { semanas: [], esta_semana: { distancia_m: 0, carreras: 0 }, total: 0, records: { mejor_5k: null, mejor_10k: null, mas_larga: null } }
    if (url.pathname === '/api/carreras/planes') return []
    if (url.pathname === '/api/carreras') return { total: 0, limit: 3, offset: 0, items: [] }
    return undefined
  })
}

const CORRIENDO = { fase: 'corriendo' as const, id: 'u1', segundos: 760, distancia_m: 2300, ritmo_actual_s_km: 330, ritmo_promedio_s_km: 350 }

beforeEach(() => { localStorage.setItem('mi-gym.persona', '1') })
afterEach(() => { delete window.RumboNativo; localStorage.clear() })

async function terminarConfirmando(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByRole('button', { name: 'Terminar' }))
  const dialogo = await screen.findByRole('dialog', { name: '¿Terminar la carrera?' })
  await u.click(within(dialogo).getByRole('button', { name: 'Terminar' }))
}

describe('CarreraEnCurso', () => {
  it('muestra tiempo, distancia y ritmo y pausa', async () => {
    api({ importadas: [], descartadas: [] })
    const p = instalarPuente({ estado: CORRIENDO })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    expect(await screen.findByText('12:40')).toBeInTheDocument()
    expect(screen.getByText('2,30 km')).toBeInTheDocument()
    expect(screen.getByText('5:30 /km')).toBeInTheDocument()
    expect(screen.getByText('5:50 /km')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Pausa' }))
    expect(p.pausar).toHaveBeenCalledTimes(1)
  })

  it('pausada ofrece Reanudar; con objetivo e intervalo muestra el avance', async () => {
    api({ importadas: [], descartadas: [] })
    const p = instalarPuente({ estado: { ...CORRIENDO, fase: 'pausada', progreso_objetivo: 0.4, intervalo: { indice: 3, total: 18, tipo: 'caminar', restante_s: 45 } } })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    expect(await screen.findByRole('progressbar', { name: 'Avance hacia el objetivo' })).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByText(/Intervalo 3 de 18/)).toBeInTheDocument()
    expect(screen.getByText('0:45')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Reanudar' }))
    expect(p.reanudar).toHaveBeenCalledTimes(1)
  })

  it('Terminar importa y abre el resumen', async () => {
    const { llamadas } = api({ importadas: [{ uid: 'u1', id: 7 }], descartadas: [] })
    const p = instalarPuente({ estado: CORRIENDO, terminar: JSON.stringify({ id: 'u1' }) })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    await terminarConfirmando(u)
    expect(p.terminar).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'POST' && l.ruta === '/api/carreras/importar')).toBe(true))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'GET' && l.ruta === '/api/carreras/7')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Carrera libre' })).toBeInTheDocument()
  })

  it('una carrera descartada se explica y no abre resumen', async () => {
    const { llamadas } = api({ importadas: [], descartadas: ['u1'] })
    instalarPuente({ estado: CORRIENDO, terminar: JSON.stringify({ id: 'u1' }) })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    await terminarConfirmando(u)
    expect(await screen.findByText('La carrera fue muy corta o no hubo señal de GPS, así que no se guardó.')).toBeInTheDocument()
    expect(llamadas.some(l => l.ruta.startsWith('/api/carreras/7'))).toBe(false)
  })

  it('si la carrera no aparece en ninguna lista avisa y no se queda trabado', async () => {
    api({ importadas: [], descartadas: [] })
    instalarPuente({ estado: CORRIENDO, terminar: JSON.stringify({ id: 'u1' }) })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    await terminarConfirmando(u)
    expect(await screen.findByText(/No pudimos guardar la carrera/)).toBeInTheDocument()
    expect(screen.getByText(/Quedó guardada en el celular; aparece la próxima vez que abras la app./)).toBeInTheDocument()
    expect(screen.queryByText(/se guarda sola/)).not.toBeInTheDocument()
  })

  it('una carrera terminada desde la notificación se importa igual', async () => {
    const { llamadas } = api({ importadas: [{ uid: 'u1', id: 7 }], descartadas: [] })
    instalarPuente({ estado: { ...CORRIENDO, fase: 'terminada' } })
    verApp('/correr/en-curso')
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'GET' && l.ruta === '/api/carreras/7')).toBe(true))
  })

  it('con la carrera inactiva vuelve a Correr', async () => {
    api({ importadas: [], descartadas: [] })
    instalarPuente()
    verApp('/correr/en-curso')
    expect(await screen.findByRole('button', { name: 'Empezar' })).toBeInTheDocument()
  })

  it('mientras se guarda muestra Guardando, bloquea los botones y deja volver', async () => {
    const { fetch } = api({ importadas: [], descartadas: [] })
    vi.stubGlobal('fetch', (e: RequestInfo | URL, i?: RequestInit) => (String(e).includes('/importar') ? new Promise<Response>(() => {}) : fetch(e, i)))
    instalarPuente({ estado: CORRIENDO, terminar: JSON.stringify({ id: 'u1' }) })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    await terminarConfirmando(u)
    expect(await screen.findByText(/Guardando/)).toBeInTheDocument()
    expect(screen.getByText(/aparece la próxima vez que abras la app/)).toBeInTheDocument()
    expect(screen.queryByText(/se guarda sola/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pausa' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Terminar' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Volver a Correr' })).toBeInTheDocument()
  })

  it('si cambió la persona, no abre el resumen y avisa en quién quedó', async () => {
    const { llamadas } = api({ importadas: [{ uid: 'u1', id: 7 }], descartadas: [] })
    localStorage.setItem('rumbo.carrera.persona', '2')
    instalarPuente({ estado: CORRIENDO, terminar: JSON.stringify({ id: 'u1' }) })
    const u = userEvent.setup()
    verApp('/correr/en-curso')
    await terminarConfirmando(u)
    expect(await screen.findByText('La carrera quedó guardada en Ana.')).toBeInTheDocument()
    expect(llamadas.some(l => l.ruta === '/api/carreras/7')).toBe(false)
  })
})
