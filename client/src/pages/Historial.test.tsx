import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { instalarApi, verApp } from '../test/utils'

const fecha = new Date(2026, 10, 25, 18, 30).toISOString()

const ITEM = { id: 7, fecha, titulo: 'Fuerza – Día A', estado: 'finalizada', duracion: 2700, nota: null, series_hechas: 5, volumen_kg: 1480, ejercicios: 2, nombres: ['Press de banca', 'Sentadilla'] }

const DETALLE = {
  id: 7, rutina_id: 1, dia_id: 10, titulo: 'Fuerza – Día A', fecha, fin: fecha, duracion: 2700, nota: 'Buen día', estado: 'finalizada',
  ejercicios: [
    { ejercicio_id: 'Bench', nombre: 'Press de banca', musculo_principal: 'Pecho', equipo: 'Barra', img_ini: null, img_fin: null, media_propia: null, orden: 0, series_plan: 2, reps_plan: '8', descanso_seg: 90,
      series: [{ n: 1, peso_kg: 60, reps: 8, rpe: null, hecha: true }, { n: 2, peso_kg: 62.5, reps: 6, rpe: null, hecha: true }] },
  ],
  resumen: { series_hechas: 2, ejercicios: 1, volumen_kg: 855, records: [] },
}

function api(items = [ITEM]) {
  return instalarApi((metodo, url) => {
    if (url.pathname === '/api/sesiones' && metodo === 'GET') return { total: items.length, limit: 20, offset: 0, items }
    if (url.pathname === '/api/sesiones/7' && metodo === 'GET') return DETALLE
    if (url.pathname === '/api/sesiones/7' && metodo === 'DELETE') return { ok: true }
    return undefined
  })
}

describe('Historial', () => {
  it('lista los entrenamientos pasados con fecha, duración y volumen', async () => {
    api()
    verApp('/historial')
    expect(await screen.findByRole('heading', { name: 'Historial' })).toBeInTheDocument()
    const enlace = await screen.findByRole('link', { name: /Fuerza – Día A/ })
    expect(enlace).toHaveAttribute('href', '/historial/7')
    expect(enlace).toHaveTextContent('25 nov')
    expect(enlace).toHaveTextContent('45 min')
    expect(enlace).toHaveTextContent('1.480 kg')
    expect(enlace).toHaveTextContent('Press de banca, Sentadilla')
  })

  it('Historial muestra ícono y minutos para "Clase: X" sin series', async () => {
    api([{ ...ITEM, id: 9, titulo: 'Clase: Funcional en casa', duracion: 1260, series_hechas: 0, volumen_kg: 0, ejercicios: 0, nombres: [] }, ITEM])
    verApp('/historial')
    const clase = await screen.findByRole('link', { name: /Clase: Funcional en casa/ })
    expect(clase).toHaveTextContent('21 min')
    expect(clase).not.toHaveTextContent('series')
    expect(clase).not.toHaveTextContent('kg')
    expect(clase.querySelector('[data-icono="clase"]')).not.toBeNull()
    const gym = screen.getByRole('link', { name: /Fuerza – Día A/ })
    expect(gym).toHaveTextContent('5 series')
    expect(gym.querySelector('[data-icono="clase"]')).toBeNull()
  })

  it('una sesión normal llamada "Clase: X" con series se muestra como siempre', async () => {
    api([{ ...ITEM, id: 8, titulo: 'Clase: X', duracion: 1800, series_hechas: 4, volumen_kg: 900 }])
    verApp('/historial')
    const fila = await screen.findByRole('link', { name: /Clase: X/ })
    expect(fila).toHaveTextContent('4 series')
    expect(fila).toHaveTextContent('900 kg')
    expect(fila.querySelector('[data-icono="clase"]')).toBeNull()
  })

  it('detalle de clase oculta Volumen/Series/Ejercicios', async () => {
    const detalleClase = { ...DETALLE, id: 9, titulo: 'Clase: Funcional en casa', duracion: 1260, nota: null, ejercicios: [], resumen: { series_hechas: 0, ejercicios: 0, volumen_kg: 0, records: [] } }
    instalarApi((metodo, url) => (url.pathname === '/api/sesiones/9' && metodo === 'GET' ? detalleClase : undefined))
    verApp('/historial/9')
    expect(await screen.findByRole('heading', { name: 'Clase: Funcional en casa' })).toBeInTheDocument()
    const resumen = within(screen.getByRole('region', { name: 'Resumen del entrenamiento' }))
    expect(resumen.getByText('Duración')).toBeInTheDocument()
    expect(resumen.queryByText('Volumen total')).toBeNull()
    expect(resumen.queryByText('Series')).toBeNull()
    expect(resumen.queryByText('Ejercicios')).toBeNull()
  })

  it('sin entrenamientos muestra un estado vacío con acceso a entrenar', async () => {
    api([])
    verApp('/historial')
    expect(await screen.findByText(/Todavía no registraste entrenamientos/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a entrenar' })).toHaveAttribute('href', '/entrenar')
  })

  it('muestra el detalle con las series de cada ejercicio', async () => {
    api()
    verApp('/historial/7')
    expect(await screen.findByRole('heading', { name: 'Fuerza – Día A' })).toBeInTheDocument()
    const ej = within(await screen.findByRole('region', { name: 'Press de banca' }))
    expect(ej.getByText('60 kg × 8')).toBeInTheDocument()
    expect(ej.getByText('62,5 kg × 6')).toBeInTheDocument()
    expect(screen.getByText(/Buen día/)).toBeInTheDocument()
  })

  it('una sesión sin peso cargado no muestra 0 kg en la lista', async () => {
    api([{ ...ITEM, volumen_kg: 0 }])
    verApp('/historial')
    const fila = await screen.findByRole('link', { name: /Fuerza – Día A/ })
    expect(fila).toHaveTextContent('5 series')
    expect(fila).not.toHaveTextContent('kg')
  })

  it('el detalle sin peso muestra solo las repeticiones y oculta el volumen', async () => {
    const sinPeso = {
      ...DETALLE,
      ejercicios: [{ ...DETALLE.ejercicios[0], series: [{ n: 1, peso_kg: null, reps: 10, rpe: null, hecha: true }, { n: 2, peso_kg: 20, reps: 8, rpe: null, hecha: true }] }],
      resumen: { series_hechas: 2, ejercicios: 1, volumen_kg: 0, records: [] },
    }
    instalarApi((metodo, url) => (url.pathname === '/api/sesiones/7' && metodo === 'GET' ? sinPeso : undefined))
    verApp('/historial/7')
    const ej = within(await screen.findByRole('region', { name: 'Press de banca' }))
    expect(ej.getByText('10 reps')).toBeInTheDocument()
    expect(ej.getByText('20 kg × 8')).toBeInTheDocument()
    expect(ej.queryByText(/–/)).toBeNull()
    const resumen = within(screen.getByRole('region', { name: 'Resumen del entrenamiento' }))
    expect(resumen.queryByText('Volumen total')).toBeNull()
    expect(resumen.getByText('Series')).toBeInTheDocument()
  })

  it('borra un entrenamiento con confirmación y vuelve a la lista', async () => {
    const { llamadas } = api()
    verApp('/historial/7')
    await screen.findByRole('heading', { name: 'Fuerza – Día A' })
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar entrenamiento' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/No se puede deshacer/)).toBeInTheDocument()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'DELETE' && l.ruta === '/api/sesiones/7')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Historial' })).toBeInTheDocument()
  })

  it('cancelar la confirmación no borra nada', async () => {
    const { llamadas } = api()
    verApp('/historial/7')
    await screen.findByRole('heading', { name: 'Fuerza – Día A' })
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar entrenamiento' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(llamadas.some(l => l.metodo === 'DELETE')).toBe(false)
  })
})
