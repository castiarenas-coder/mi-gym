import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AlimentoCatalogo, AlimentoPropio, Registro, RegistroDia } from '../../api/tipos'
import { sumarDias } from '../../api/nutricion'
import { fechaLarga, hoyLocal } from '../../lib/formato'
import { instalarApi, verApp } from '../../test/utils'
import { guardarModoDetallado, modoDetallado } from './detallado'

const cat = (id: string, nombre: string, kcal100: number, g: number): AlimentoCatalogo => ({
  id, nombre, grupo: 'frutas', por100: { kcal: kcal100, prot: 1, carb: 20, grasa: 0, fibra: 1 }, porcion: { texto: '1 unidad', g }, paso_g: 10,
  tags: [], alergenos: [], carne: null, costo: 1, basico: true, fuente: 'usda',
})
const CATALOGO = [cat('arroz', 'Arroz', 130, 150), cat('limon', 'Limón', 29, 60), cat('manzana', 'Manzana', 52, 180)]
const propio = (uid: string, nombre: string, extra: Partial<AlimentoPropio> = {}): AlimentoPropio => ({
  uid, nombre, porcion_texto: '1 porción', porcion_g: 100, kcal: 300, prot: 5, carb: 40, grasa: 10, ...extra,
})
const TORTA = propio('p1', 'Torta casera')
const ALFAJOR = propio('p2', 'Alfajor', { porcion_g: null, porcion_texto: '1 unidad', kcal: 200 })

const item = (extra: Partial<Registro>): Registro => ({
  uid: 'u1', origen: 'alimento', momento: null, nombre: 'Manzana', cantidad: 1, unidad: 'porcion', gramos: 180, kcal: 94, prot: 0, carb: 25, grasa: 0,
  ml: null, receta_id: null, alimento_id: 'manzana', propio_uid: null, reemplaza: null, version_anterior: false, actualizado: '2026-12-02T10:00:00.000Z', ...extra,
})
const regDia = (fecha: string, items: Registro[] = []): RegistroDia => ({
  fecha, items, totales: { kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 0 }, objetivos: null, plan_del_dia: null,
})

const json = (estado: number, cuerpo: object) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

const BLOQUEADA = { datos: {}, objetivos: null, bloqueado: { motivo: 'condicion' }, faltan: [], desactualizado: false, dias_entreno_sugeridos: [] }
interface Op { propios?: AlimentoPropio[]; recientes?: Registro[]; propioNuevo?: AlimentoPropio | Response }
function api(op: Op = {}) {
  return instalarApi((metodo, url) => {
    const p = url.pathname
    if (p === '/api/nutricion/catalogo') return CATALOGO
    if (p === '/api/nutricion/perfil') return BLOQUEADA
    if (p === '/api/nutricion/propios' && metodo === 'GET') return op.propios ?? []
    if (p === '/api/nutricion/propios' && metodo === 'POST') return op.propioNuevo ?? propio('nuevo', 'Mi pan')
    if (p === '/api/nutricion/registro' && metodo === 'GET') {
      const f = url.searchParams.get('fecha')!
      return regDia(f, f === sumarDias(hoyLocal(), -2) ? op.recientes ?? [] : [])
    }
    if (p === '/api/nutricion/registro' && metodo === 'POST') return item({})
    if (p.startsWith('/api/nutricion/propios/') && metodo === 'PATCH') return TORTA
    if (p.startsWith('/api/nutricion/propios/') && metodo === 'DELETE') return {}
    return undefined
  })
}
const posts = (llamadas: { metodo: string; ruta: string; body: unknown }[], ruta: string) => llamadas.filter(l => l.metodo === 'POST' && l.ruta === ruta)

beforeEach(() => { localStorage.clear() })

describe('Registrar: buscador', () => {
  it('"limon" encuentra "Limón" sin importar los acentos', async () => {
    api()
    verApp('/nutricion/registrar')
    await screen.findByRole('button', { name: /Limón/ })
    await userEvent.type(screen.getByRole('searchbox'), 'limon')
    expect(screen.getByRole('button', { name: /Limón/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arroz/ })).not.toBeInTheDocument()
  })

  it('muestra primero los alimentos libres y luego los usados hace poco', async () => {
    api({ propios: [TORTA], recientes: [item({})] })
    verApp('/nutricion/registrar')
    await screen.findByRole('button', { name: /Torta casera/ })
    await waitFor(() => {
      const nombres = screen.getAllByTestId('resultado').map(b => b.textContent ?? '')
      expect(nombres[0]).toMatch(/Torta casera/)
      expect(nombres[1]).toMatch(/Manzana/)
      expect(nombres[2]).toMatch(/Arroz/)
    })
  })
})

describe('Registrar: guardar', () => {
  it('modo simple: registra por porciones con el momento de la URL', async () => {
    const { llamadas } = api()
    verApp('/nutricion/registrar?momento=almuerzo')
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    await userEvent.selectOptions(screen.getByLabelText('Porciones'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'alimento', alimento_id: 'arroz', cantidad: 2, unidad: 'porcion', momento: 'almuerzo' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Nutrición' })).toBeInTheDocument()
  })

  it('sin momento en la URL no manda momento', async () => {
    const { llamadas } = api()
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'alimento', alimento_id: 'arroz', cantidad: 1, unidad: 'porcion' })
  })

  it('modo detallado: 150 g con el total en vivo', async () => {
    guardarModoDetallado(1, true)
    const { llamadas } = api()
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    await userEvent.selectOptions(screen.getByLabelText('Unidad'), 'g')
    const cantidad = screen.getByLabelText('Cantidad')
    await userEvent.clear(cantidad)
    await userEvent.type(cantidad, '150')
    expect(screen.getByText(/195 kcal/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'alimento', alimento_id: 'arroz', cantidad: 150, unidad: 'g' })
  })

  it('un alimento libre sin gramos por porción no ofrece gramos', async () => {
    guardarModoDetallado(1, true)
    api({ propios: [ALFAJOR, TORTA] })
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: /Alfajor/ }))
    expect(screen.queryByRole('option', { name: 'Gramos' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Elegir otro' }))
    await userEvent.click(screen.getByRole('button', { name: /Torta casera/ }))
    expect(screen.getByRole('option', { name: 'Gramos' })).toBeInTheDocument()
  })

  it('un alimento libre se registra con propio_uid', async () => {
    const { llamadas } = api({ propios: [TORTA] })
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: /Torta casera/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'propio', propio_uid: 'p1', cantidad: 1, unidad: 'porcion' })
  })
})

describe('Registrar: momento y fecha', () => {
  it('el momento de la URL viene elegido y "Sin momento" no lo manda', async () => {
    const { llamadas } = api()
    verApp('/nutricion/registrar?momento=almuerzo')
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    const momento = screen.getByLabelText('Momento')
    expect(momento).toHaveValue('almuerzo')
    expect(within(momento).getByRole('option', { name: 'Sin momento' })).toBeInTheDocument()
    await userEvent.selectOptions(momento, '')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'alimento', alimento_id: 'arroz', cantidad: 1, unidad: 'porcion' })
  })

  it('elegir otro momento lo manda', async () => {
    const { llamadas } = api()
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    await userEvent.selectOptions(screen.getByLabelText('Momento'), 'cena')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toMatchObject({ momento: 'cena' })
  })

  it('registra en la fecha de la URL y vuelve a ese día', async () => {
    const hace2 = sumarDias(hoyLocal(), -2)
    const { llamadas } = api()
    verApp(`/nutricion/registrar?momento=cena&fecha=${hace2}`)
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toMatchObject({ fecha: hace2, momento: 'cena' })
    expect(await screen.findByRole('heading', { level: 2, name: fechaLarga(hace2) })).toBeInTheDocument()
  })

  it('una fecha inválida, futura o de hace más de 7 días usa hoy', async () => {
    for (const fecha of [sumarDias(hoyLocal(), -8), sumarDias(hoyLocal(), 1), '2026-13-45', 'basura']) {
      const { llamadas } = api()
      const { unmount } = verApp(`/nutricion/registrar?fecha=${fecha}`)
      await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
      await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
      expect(posts(llamadas, '/api/nutricion/registro')[0].body).toMatchObject({ fecha: hoyLocal() })
      unmount()
    }
  })
})

describe('Registrar: crear alimento', () => {
  it('"No lo encuentro" crea el alimento libre y lo deja elegido para registrarlo', async () => {
    const { llamadas } = api({ propioNuevo: propio('nuevo', 'Mi pan', { kcal: 250 }) })
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: 'No lo encuentro: crear alimento' }))
    await userEvent.type(screen.getByLabelText('Nombre'), 'Mi pan')
    await userEvent.type(screen.getByLabelText('Kcal por porción'), '250')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/propios')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/propios')[0].body).toMatchObject({ nombre: 'Mi pan', kcal: 250 })
    await userEvent.click(await screen.findByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/registro')).toHaveLength(1))
    expect(posts(llamadas, '/api/nutricion/registro')[0].body).toMatchObject({ origen: 'propio', propio_uid: 'nuevo', cantidad: 1, unidad: 'porcion' })
  })

  it('muestra los errores de validación sin enviar', async () => {
    const { llamadas } = api()
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: 'No lo encuentro: crear alimento' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    expect(await screen.findByText('El nombre debe tener entre 1 y 60 caracteres')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Nombre'), 'Pan')
    await userEvent.type(screen.getByLabelText('Kcal por porción'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    expect(await screen.findByText('Las kcal por porción deben estar entre 1 y 3000')).toBeInTheDocument()
    expect(posts(llamadas, '/api/nutricion/propios')).toHaveLength(0)
  })

  it('muestra el error del servidor', async () => {
    api({ propioNuevo: json(400, { error: 'Algo salió mal en el servidor' }) })
    verApp('/nutricion/registrar')
    await userEvent.click(await screen.findByRole('button', { name: 'No lo encuentro: crear alimento' }))
    await userEvent.type(screen.getByLabelText('Nombre'), 'Pan')
    await userEvent.type(screen.getByLabelText('Kcal por porción'), '100')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    expect(await screen.findByText('Algo salió mal en el servidor')).toBeInTheDocument()
  })
})

describe('Modo detallado', () => {
  it('se recuerda por persona en localStorage', () => {
    expect(modoDetallado(1)).toBe(false)
    guardarModoDetallado(1, true)
    expect(localStorage.getItem('rf-nutri-detallado-1')).toBe('1')
    expect(modoDetallado(1)).toBe(true)
    expect(modoDetallado(2)).toBe(false)
    guardarModoDetallado(1, false)
    expect(modoDetallado(1)).toBe(false)
  })

  it('el interruptor de Hoy lo guarda y el enlace lleva a Mis alimentos', async () => {
    instalarApi((_m, url) => (url.pathname === '/api/nutricion/perfil' ? { datos: {}, objetivos: null, bloqueado: { motivo: 'condicion' }, faltan: [], desactualizado: false, dias_entreno_sugeridos: [] } : url.pathname === '/api/nutricion/registro' ? regDia(hoyLocal()) : undefined))
    verApp('/nutricion')
    const interruptor = await screen.findByRole('checkbox', { name: 'Modo detallado' })
    expect(interruptor).not.toBeChecked()
    await userEvent.click(interruptor)
    expect(localStorage.getItem('rf-nutri-detallado-1')).toBe('1')
    expect(screen.getByRole('link', { name: 'Mis alimentos' })).toHaveAttribute('href', '/nutricion/mis-alimentos')
  })
})

describe('Mis alimentos', () => {
  it('lista, edita y borra con confirmación', async () => {
    const { llamadas } = api({ propios: [TORTA] })
    verApp('/nutricion/mis-alimentos')
    expect(await screen.findByText('Torta casera')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Editar Torta casera' }))
    const nombre = screen.getByLabelText('Nombre')
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Torta nueva')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'PATCH' && l.ruta === '/api/nutricion/propios/p1')).toBe(true))
    expect(llamadas.find(l => l.metodo === 'PATCH')!.body).toMatchObject({ nombre: 'Torta nueva', kcal: 300, porcion_g: 100 })

    await userEvent.click(await screen.findByRole('button', { name: 'Borrar Torta casera' }))
    const dialogo = await screen.findByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'DELETE' && l.ruta === '/api/nutricion/propios/p1')).toBe(true))
  })

  it('crea un alimento nuevo', async () => {
    const { llamadas } = api()
    verApp('/nutricion/mis-alimentos')
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo alimento' }))
    await userEvent.type(screen.getByLabelText('Nombre'), 'Mi pan')
    await userEvent.type(screen.getByLabelText('Kcal por porción'), '250')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() => expect(posts(llamadas, '/api/nutricion/propios')).toHaveLength(1))
  })
})
