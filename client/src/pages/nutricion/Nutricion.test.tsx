import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { AlimentoCatalogo, ComidaPlan, CreditoFoto, DiaPlan, OpcionCambio, PerfilNutri, PlanNutri, RecetaDetalle, Registro, RegistroDia } from '../../api/tipos'
import { lunesDe, sumarDias } from '../../api/nutricion'
import { fechaLarga, hoyLocal } from '../../lib/formato'
import { instalarApi, verApp } from '../../test/utils'

const AVISO = /Este es un plan orientativo armado con reglas generales/
const BLOQUEO = 'Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a'
const OBJ = { kcal: 2000, prot: 120, carb: 250, grasa: 60, agua_ml: 2700 }
const SEMANA = lunesDe(new Date())

const fechaDe = (i: number) => {
  const [a, m, d] = SEMANA.split('-').map(Number)
  const f = new Date(a, m - 1, d + i)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

const comida = (momento: ComidaPlan['momento'], extra: Partial<ComidaPlan> = {}): ComidaPlan => ({
  momento, receta_id: `r-${momento}`, nombre: `Plato ${momento}`, foto: `f-${momento}`,
  items: [
    { alimento_id: 'arroz', nombre: 'Arroz', g: 150, porcion_texto: '1 taza', kcal: 200, prot: 4, carb: 44, grasa: 1 },
    { alimento_id: 'aceite', nombre: 'Aceite de oliva', g: 10, porcion_texto: '1 cucharada', kcal: 90, prot: 0, carb: 0, grasa: 10, complemento: true },
  ],
  kcal: 500, prot: 30, carb: 60, grasa: 15, marca: null, ...extra,
})
const dia = (i: number, extra: Partial<DiaPlan> = {}): DiaPlan => ({
  fecha: fechaDe(i), entrena: false, comidas: [comida('desayuno'), comida('almuerzo')], kcal: 1000, prot: 60, carb: 120, grasa: 30, aproximado: false, ...extra,
})
const plan = (extra: Partial<PlanNutri> = {}): PlanNutri => ({
  semana: SEMANA, semilla: 0, version_catalogo: 1, objetivos: OBJ, dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i)), aflojado: [], ...extra,
})
const perfil = (extra: Partial<PerfilNutri> = {}): PerfilNutri => ({
  datos: { aviso_aceptado: '2026-12-01T00:00:00.000Z' }, objetivos: OBJ, bloqueado: null, faltan: [], desactualizado: false, dias_entreno_sugeridos: [], ...extra,
})
const RECETA: RecetaDetalle = {
  id: 'r-almuerzo', nombre: 'Plato almuerzo', momentos: ['almuerzo'], minutos: 20, costo: 1, componentes: [],
  pasos: ['Hervir el arroz.', 'Servir con aceite.'], etiquetas: { tags: [], alergenos: [], costo: 1, carnes: [] },
}
const CREDITOS: CreditoFoto[] = [
  { id: 'f-almuerzo', autor: '<b>Ana</b> Pérez', licencia: 'CC BY 4.0', licencia_url: 'https://creativecommons.org/licenses/by/4.0/', original_url: 'https://commons.wikimedia.org/x', nota: 'redimensionada' },
  { id: 'f-desayuno', autor: 'Luis', licencia: 'CC0', licencia_url: 'javascript:alert(1)', original_url: 'https://commons.wikimedia.org/y' },
]

const json = (estado: number, cuerpo: object) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

const reg = (extra: Partial<Registro> = {}): Registro => ({
  uid: 'u1', origen: 'alimento', momento: null, nombre: 'Banana', cantidad: 1, unidad: 'porcion', gramos: 100, kcal: 90, prot: 1, carb: 22, grasa: 0,
  ml: null, receta_id: null, alimento_id: 'banana', propio_uid: null, reemplaza: null, version_anterior: false, actualizado: '2026-12-02T10:00:00.000Z', ...extra,
})
const regPlan = (momento: ComidaPlan['momento'], extra: Partial<Registro> = {}) =>
  reg({ uid: `pm|1|${hoyLocal()}|${momento}`, origen: 'plan', momento, nombre: `Plato ${momento}`, kcal: 500, prot: 30, carb: 60, grasa: 15, receta_id: `r-${momento}`, alimento_id: null, ...extra })
const regDia = (items: Registro[] = [], extra: Partial<RegistroDia> = {}): RegistroDia => ({
  fecha: hoyLocal(), items, totales: { kcal: items.reduce((a, i) => a + i.kcal, 0), prot: 0, carb: 0, grasa: 0, ml: items.reduce((a, i) => a + (i.ml ?? 0), 0) },
  objetivos: OBJ, plan_del_dia: null, ...extra,
})
const OPCION: OpcionCambio = { receta_id: 'r-otra', nombre: 'Ensalada completa', foto: null, kcal: 480, prot: 28, carb: 50, grasa: 14, items: [] }

const ARROZ: AlimentoCatalogo = {
  id: 'arroz', nombre: 'Arroz', grupo: 'cereales', por100: { kcal: 130, prot: 3, carb: 28, grasa: 0, fibra: 1 }, porcion: { texto: '1 taza', g: 150 }, paso_g: 10,
  tags: [], alergenos: [], carne: null, costo: 1, basico: true, fuente: 'usda',
}
interface Op { perfil?: PerfilNutri; plan?: PlanNutri | Response; receta?: RecetaDetalle | null; registro?: (fecha: string) => RegistroDia | Response; cambios?: OpcionCambio[]; post?: Response }
function api(op: Op = {}) {
  return instalarApi((metodo, url) => {
    const p = url.pathname
    if (p === '/api/nutricion/registro' && metodo === 'GET') { const f = url.searchParams.get('fecha')!; return op.registro ? op.registro(f) : regDia([], { fecha: f }) }
    if (p === '/api/nutricion/registro' && metodo === 'POST' && op.post) return op.post
    if (p.startsWith('/api/nutricion/registro')) return reg()
    if (p === '/api/nutricion/catalogo') return [ARROZ]
    if (p === '/api/nutricion/propios') return []
    if (p === '/api/nutricion/cambios') return { opciones: op.cambios ?? [OPCION] }
    if (p === '/api/nutricion/perfil') return op.perfil ?? perfil()
    if (p === '/api/nutricion/planes' && metodo === 'POST') return op.plan ?? plan()
    if (p.startsWith('/api/nutricion/recetas/')) return op.receta === null ? undefined : (op.receta ?? RECETA)
    if (p === '/api/nutricion/creditos') return CREDITOS
    return undefined
  })
}
const regenero = (l: { body: unknown }) => (l.body as { regenerar?: boolean } | undefined)?.regenerar === true

describe('Nutrición: hoy', () => {
  it('sin cuestionario muestra la tarjeta con "Empezar"', async () => {
    api({ perfil: perfil({ datos: {}, objetivos: null, faltan: ['cuestionario'] }) })
    verApp('/nutricion')
    const empezar = await screen.findByRole('link', { name: 'Empezar' })
    expect(empezar).toHaveAttribute('href', '/nutricion/cuestionario')
  })

  it('cuestionario a medias (aviso aceptado, faltan cuestionario): ofrece "Empezar" y no pide ningún plan', async () => {
    const { llamadas } = api({ perfil: perfil({ datos: { aviso_aceptado: '2026-12-01T00:00:00.000Z', condicion: false, paso: 1, momentos: ['desayuno', 'almuerzo', 'cena'] }, objetivos: null, faltan: ['cuestionario'] }) })
    verApp('/nutricion')
    expect(await screen.findByRole('link', { name: 'Empezar' })).toHaveAttribute('href', '/nutricion/cuestionario')
    expect(llamadas.some(l => l.ruta === '/api/nutricion/planes')).toBe(false)
  })

  it('falta la respuesta de embarazo: la pide, lleva al primer paso y no pide ningún plan', async () => {
    const { llamadas } = api({ perfil: perfil({ datos: { aviso_aceptado: '2026-12-01T00:00:00.000Z', completo: true, paso: 8 }, objetivos: null, faltan: ['embarazo'] }) })
    verApp('/nutricion')
    expect(await screen.findByText(/embarazo o lactancia/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar mis respuestas' })).toHaveAttribute('href', '/nutricion/cuestionario?paso=0')
    expect(llamadas.some(l => l.ruta === '/api/nutricion/planes')).toBe(false)
  })

  it('las comidas muestran "Antes de entrenar", "Después de entrenar" y "Repetida"', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { comidas: [comida('almuerzo', { marca: 'antes' }), comida('cena', { marca: 'despues', repetida: true })] })) }) })
    verApp('/nutricion')
    expect(within(await screen.findByRole('link', { name: /Plato almuerzo/ })).getByText('Antes de entrenar')).toBeInTheDocument()
    const cena = screen.getByRole('link', { name: /Plato cena/ })
    expect(within(cena).getByText('Después de entrenar')).toBeInTheDocument()
    expect(within(cena).getByText('Repetida')).toBeInTheDocument()
  })

  it('día aproximado: explica que faltan alimentos y dónde sumarlos', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { aproximado: true })) }) })
    verApp('/nutricion')
    expect(await screen.findByText(/no llegamos a tu meta con los alimentos que marcaste: sumá más alimentos en Editar mis respuestas/)).toBeInTheDocument()
  })

  it('bloqueado muestra el texto fijo y no pide ningún plan', async () => {
    const { llamadas } = api({ perfil: perfil({ bloqueado: { motivo: 'condicion' }, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
    expect(llamadas.some(l => l.ruta === '/api/nutricion/planes')).toBe(false)
    expect(screen.queryByText(/kcal/)).not.toBeInTheDocument()
  })

  it('si el plan responde 409 (bloqueado después de armar) muestra el bloqueo', async () => {
    api({ plan: json(409, { error: 'bloqueado', motivo: 'condicion' }) })
    verApp('/nutricion')
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
  })

  it('faltan datos: los lista con un enlace al cuestionario', async () => {
    api({ perfil: perfil({ faltan: ['altura', 'peso'], objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText(/altura/)).toBeInTheDocument()
    expect(screen.getByText(/peso/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar mis respuestas' })).toHaveAttribute('href', '/nutricion/cuestionario')
  })

  it('con plan muestra hoy: meta de kcal, barras de macros, agua y comidas con foto', async () => {
    api({ registro: f => regDia([reg({ kcal: 1850 })], { fecha: f }) })
    verApp('/nutricion')
    expect(await screen.findByText(/1850 de 2000 kcal/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Proteína/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Carbohidratos/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Grasas/ })).toBeInTheDocument()
    expect(screen.getByText(/2700 ml/)).toBeInTheDocument()
    const enlace = screen.getByRole('link', { name: /Plato almuerzo/ })
    expect(enlace).toHaveAttribute('href', `/nutricion/comida/${SEMANA}/${hoyLocal()}/almuerzo`)
    expect(within(enlace).getByText('1 taza')).toBeInTheDocument()
    expect(within(enlace).getByText(/500 kcal/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver la semana' })).toHaveAttribute('href', '/nutricion/semana')
    expect(screen.getByRole('link', { name: 'Lista de compras' })).toHaveAttribute('href', '/nutricion/compras')
    expect(screen.getByRole('link', { name: 'Historial' })).toHaveAttribute('href', '/nutricion/historial')
    expect(screen.getByRole('link', { name: 'Editar mis respuestas' })).toBeInTheDocument()
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('desactualizado: avisa y el botón arma el plan de nuevo', async () => {
    const { llamadas } = api({ perfil: perfil({ desactualizado: true }) })
    verApp('/nutricion')
    expect(await screen.findByText('Tus datos cambiaron. ¿Armamos el plan de nuevo?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Armar mi plan' }))
    await waitFor(() => expect(llamadas.some(regenero)).toBe(true))
  })

  it('foto rota: muestra el ícono del grupo y no la imagen', async () => {
    api()
    verApp('/nutricion')
    const enlace = await screen.findByRole('link', { name: /Plato almuerzo/ })
    const img = enlace.querySelector('img')!
    fireEvent.error(img)
    expect(enlace.querySelector('img')).toBeNull()
    expect(enlace.querySelector('.nutri-foto--icono')).not.toBeNull()
  })

  it('comida sin foto (null) muestra el ícono directo', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { comidas: [comida('almuerzo', { foto: null })] })) }) })
    verApp('/nutricion')
    const enlace = await screen.findByRole('link', { name: /Plato almuerzo/ })
    expect(enlace.querySelector('img')).toBeNull()
    expect(enlace.querySelector('.nutri-foto--icono')).not.toBeNull()
  })
})

describe('Nutrición: semana', () => {
  it('ofrece el enlace a la lista de compras', async () => {
    api()
    verApp('/nutricion/semana')
    expect(await screen.findByRole('link', { name: 'Lista de compras' })).toHaveAttribute('href', '/nutricion/compras')
  })

  it('muestra los 7 días con totales, aproximados, avisos y complementos', async () => {
    api({ plan: plan({
      dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, i === 2 ? { aproximado: true, avisos: ['Sin opciones para la merienda.'] } : {})),
      aflojado: ['presupuesto'], avisos: ['Un aviso general del plan.'],
    }) })
    verApp('/nutricion/semana')
    expect(await screen.findAllByText('1000 kcal')).toHaveLength(7)
    expect(screen.getAllByText(/Aproximado/)).toHaveLength(1)
    expect(screen.getByText('Sin opciones para la merienda.')).toBeInTheDocument()
    expect(screen.getByText('Un aviso general del plan.')).toBeInTheDocument()
    expect(screen.getByText(/presupuesto/)).toBeInTheDocument()
    expect(screen.getAllByText('+ complemento').length).toBeGreaterThan(0)
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('las comidas de la semana muestran antes/después de entrenar y repetida', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { comidas: [comida('almuerzo', { marca: 'antes' }), comida('cena', { marca: 'despues', repetida: true })] })) }) })
    verApp('/nutricion/semana')
    expect(await screen.findAllByText('Antes de entrenar')).toHaveLength(7)
    expect(screen.getAllByText('Después de entrenar')).toHaveLength(7)
    expect(screen.getAllByText('Repetida')).toHaveLength(7)
  })

  it('"Armar otra versión" pide confirmar y recién ahí regenera', async () => {
    const { llamadas } = api()
    verApp('/nutricion/semana')
    await userEvent.click(await screen.findByRole('button', { name: 'Armar otra versión' }))
    expect(screen.getByText('Se reemplaza el plan de esta semana')).toBeInTheDocument()
    expect(llamadas.some(regenero)).toBe(false)
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Armar otra versión' }))
    await waitFor(() => expect(llamadas.some(regenero)).toBe(true))
  })

  it('cancelar no regenera', async () => {
    const { llamadas } = api()
    verApp('/nutricion/semana')
    await userEvent.click(await screen.findByRole('button', { name: 'Armar otra versión' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(llamadas.some(regenero)).toBe(false)
  })
})

describe('Nutrición: comida', () => {
  const ruta = `/nutricion/comida/${SEMANA}/${fechaDe(0)}/almuerzo`

  it('muestra porción casera, gramos, pasos, macros y el crédito de la foto', async () => {
    api()
    verApp(ruta)
    expect(await screen.findByRole('heading', { name: 'Plato almuerzo' })).toBeInTheDocument()
    expect(screen.getByText('1 taza')).toBeInTheDocument()
    expect(screen.getByText('150 g')).toBeInTheDocument()
    expect(await screen.findByText('Hervir el arroz.')).toBeInTheDocument()
    expect(screen.getByText(/500 kcal/)).toBeInTheDocument()
    expect(screen.getByText('+ complemento')).toBeInTheDocument()
    // el autor es texto, nunca HTML
    expect(await screen.findByText(/<b>Ana<\/b> Pérez, CC BY 4.0/)).toBeInTheDocument()
    expect(document.querySelector('figcaption b')).toBeNull()
    expect(screen.getByText(/CC BY 4.0 · redimensionada/)).toBeInTheDocument()
  })

  it('si la porción casera ya son los gramos, no los repite', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { comidas: [comida('almuerzo', { items: [{ alimento_id: 'nuez', nombre: 'Nueces', g: 50, porcion_texto: '50 g', kcal: 1, prot: 1, carb: 1, grasa: 1 }] })] })) }) })
    verApp(ruta)
    expect(await screen.findByText('Nueces')).toBeInTheDocument()
    expect(screen.getAllByText('50 g')).toHaveLength(1)
  })

  it('sin receta en el catálogo (404) se muestra igual, sin pasos', async () => {
    api({ receta: null })
    verApp(ruta)
    expect(await screen.findByText('1 taza')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Hervir el arroz.')).not.toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('Nutrición: enlaces directos y errores', () => {
  const sinPlan = (llamadas: { ruta: string }[]) => llamadas.every(l => l.ruta !== '/api/nutricion/planes')

  it('semana que no es la actual: mensaje amable y ninguna llamada al plan', async () => {
    const { llamadas } = api()
    verApp(`/nutricion/comida/2020-01-06/2020-01-06/almuerzo`)
    expect(await screen.findByText(/No encontramos esa comida/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Nutrición' })).toBeInTheDocument()
    expect(sinPlan(llamadas)).toBe(true)
  })

  it('semana basura, fecha fuera de la semana o momento inválido: sin llamada', async () => {
    for (const ruta of [`/nutricion/comida/abc/${fechaDe(0)}/almuerzo`, `/nutricion/comida/${SEMANA}/2020-01-01/almuerzo`, `/nutricion/comida/${SEMANA}/${fechaDe(0)}/brunch`]) {
      const { llamadas } = api()
      const r = verApp(ruta)
      expect(await screen.findByText(/No encontramos esa comida/)).toBeInTheDocument()
      expect(sinPlan(llamadas)).toBe(true)
      r.unmount()
    }
  })

  it('Comida: un 400 con faltan muestra la vista amable', async () => {
    api({ plan: json(400, { error: 'Faltan datos (crudo)', faltan: ['altura'] }) })
    verApp(`/nutricion/comida/${SEMANA}/${fechaDe(0)}/almuerzo`)
    expect(await screen.findByText(/La altura/)).toBeInTheDocument()
    expect(screen.queryByText(/crudo/)).not.toBeInTheDocument()
  })

  it('Semana: muestra el banner de desactualizado', async () => {
    api({ perfil: perfil({ desactualizado: true }) })
    verApp('/nutricion/semana')
    expect(await screen.findByText('Tus datos cambiaron. ¿Armamos el plan de nuevo?')).toBeInTheDocument()
  })

  it('Semana: si regenerar falla, cierra el diálogo y muestra el error', async () => {
    let n = 0
    instalarApi((metodo, url, body) => {
      if (url.pathname === '/api/nutricion/perfil') return perfil()
      if (url.pathname === '/api/nutricion/planes' && metodo === 'POST') {
        return (body as { regenerar?: boolean }).regenerar ? (n++, json(500, { error: 'Falló el armado' })) : plan()
      }
      return undefined
    })
    verApp('/nutricion/semana')
    await userEvent.click(await screen.findByRole('button', { name: 'Armar otra versión' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Armar otra versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Falló el armado')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(n).toBe(1)
  })

  it('Semana: los gramos se redondean', async () => {
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, { comidas: [comida('almuerzo', { items: [{ alimento_id: 'a', nombre: 'Arroz', g: 150.4999, porcion_texto: '1 taza', kcal: 1, prot: 1, carb: 1, grasa: 1 }] })] })) }) })
    verApp('/nutricion/semana')
    expect((await screen.findAllByText(/Arroz 150 g/)).length).toBe(7)
  })
})

describe('FotoAlimento', () => {
  it('al cambiar el id vuelve a intentar cargar la imagen', async () => {
    const { FotoAlimento } = await import('../../components/nutricion/FotoAlimento')
    const { render } = await import('@testing-library/react')
    const { rerender, container } = render(<FotoAlimento id="a" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    rerender(<FotoAlimento id="b" />)
    expect(container.querySelector('img')).not.toBeNull()
  })
})

describe('Créditos de fotos', () => {
  it('lista autor y licencia; solo enlaza licencias https', async () => {
    api()
    verApp('/ajustes/creditos-fotos')
    expect(await screen.findByRole('heading', { name: 'Créditos de fotos' })).toBeInTheDocument()
    expect(await screen.findByText(/<b>Ana<\/b> Pérez/)).toBeInTheDocument()
    const https = screen.getByRole('link', { name: 'CC BY 4.0' })
    expect(https).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/')
    expect(screen.queryByRole('link', { name: 'CC0' })).toBeNull()
    expect(screen.getByText('CC0')).toBeInTheDocument()
    expect(screen.getAllByText('· redimensionada')).toHaveLength(1)
  })

  it('Ajustes enlaza a Créditos de fotos', async () => {
    api()
    verApp('/ajustes')
    const enlace = await screen.findByRole('link', { name: 'Créditos de fotos' })
    expect(enlace).toHaveAttribute('href', '/ajustes/creditos-fotos')
  })
})

describe('Nutrición: registro del día', () => {
  const llamadasA = (llamadas: { metodo: string; ruta: string; body?: unknown }[], metodo: string, ruta: string) => llamadas.filter(l => l.metodo === metodo && l.ruta.startsWith(ruta))

  it('tildar "Comí esto" registra la comida del plan', async () => {
    const { llamadas } = api()
    verApp('/nutricion')
    const casillas = await screen.findAllByRole('checkbox', { name: 'Comí esto' })
    await userEvent.click(casillas[1])
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')).toHaveLength(1))
    expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'plan', semana: SEMANA, momento: 'almuerzo' })
  })

  it('destildar borra el registro de esa comida por su uid', async () => {
    const { llamadas } = api({ registro: f => regDia([regPlan('almuerzo')], { fecha: f }) })
    verApp('/nutricion')
    const casillas = await screen.findAllByRole('checkbox', { name: 'Comí esto' })
    expect(casillas[1]).toBeChecked()
    expect(casillas[0]).not.toBeChecked()
    await userEvent.click(casillas[1])
    await waitFor(() => expect(llamadasA(llamadas, 'DELETE', '/api/nutricion/registro/')).toHaveLength(1))
    expect(decodeURIComponent(llamadasA(llamadas, 'DELETE', '/api/nutricion/registro/')[0].ruta)).toBe(`/api/nutricion/registro/pm|1|${hoyLocal()}|almuerzo`)
  })

  it('"+ 250 ml" registra agua y "Deshacer" borra el último registro de agua', async () => {
    const agua = (uid: string, actualizado: string) => reg({ uid, origen: 'agua', nombre: 'Agua', kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 250, alimento_id: null, cantidad: null, unidad: null, gramos: null, actualizado })
    // a1 se tocó después que a2 aunque viene primero: Deshacer borra la de mayor `actualizado`.
    const { llamadas } = api({ registro: f => regDia([agua('a1', '2026-12-02T12:00:00.000Z'), agua('a2', '2026-12-02T09:00:00.000Z')], { fecha: f }) })
    verApp('/nutricion')
    expect(await screen.findByText(/500 de 2700 ml/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '+ 250 ml' }))
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')).toHaveLength(1))
    expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'agua', ml: 250 })
    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(llamadasA(llamadas, 'DELETE', '/api/nutricion/registro/')).toHaveLength(1))
    expect(llamadasA(llamadas, 'DELETE', '/api/nutricion/registro/')[0].ruta).toBe('/api/nutricion/registro/a1')
  })

  it('"Deshacer" está deshabilitado sin agua registrada', async () => {
    api()
    verApp('/nutricion')
    expect(await screen.findByRole('button', { name: 'Deshacer' })).toBeDisabled()
  })

  it('"Cambiar" lista las opciones y elegir una registra el cambio', async () => {
    const { llamadas } = api()
    verApp('/nutricion')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Cambiar' }))[1])
    const dlg = await screen.findByRole('dialog')
    expect(await within(dlg).findByText('Ensalada completa')).toBeInTheDocument()
    expect(llamadasA(llamadas, 'GET', '/api/nutricion/cambios')[0].ruta).toBe(`/api/nutricion/cambios?semana=${SEMANA}&fecha=${hoyLocal()}&momento=almuerzo`)
    expect(within(dlg).getByText(/480 kcal/)).toBeInTheDocument()
    await userEvent.click(within(dlg).getByRole('button', { name: /Elegir/ }))
    await waitFor(() => expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')).toHaveLength(1))
    expect(llamadasA(llamadas, 'POST', '/api/nutricion/registro')[0].body).toEqual({ fecha: hoyLocal(), origen: 'cambio', semana: SEMANA, momento: 'almuerzo', receta_id: 'r-otra' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('sin opciones el diálogo muestra el texto fijo', async () => {
    api({ cambios: [] })
    verApp('/nutricion')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Cambiar' }))[0])
    expect(await within(await screen.findByRole('dialog')).findByText('No encontramos otra opción con tus restricciones')).toBeInTheDocument()
  })

  it('una comida cambiada muestra lo que comió "en lugar de" la del plan', async () => {
    api({ registro: f => regDia([regPlan('almuerzo', { origen: 'cambio', nombre: 'Ensalada completa', receta_id: 'r-otra', reemplaza: 'r-almuerzo' })], { fecha: f }) })
    verApp('/nutricion')
    expect(await screen.findByText(/Ensalada completa/)).toBeInTheDocument()
    expect(screen.getByText(/en lugar de Plato almuerzo/)).toBeInTheDocument()
  })

  it('un registro de una versión anterior del plan lo avisa', async () => {
    api({ registro: f => regDia([regPlan('almuerzo', { version_anterior: true, nombre: 'Plato viejo' })], { fecha: f }) })
    verApp('/nutricion')
    expect(await screen.findByText('(versión anterior del plan)')).toBeInTheDocument()
    expect(screen.getByText(/Plato viejo/)).toBeInTheDocument()
  })

  it('"+ Extra" lleva a registrar en ese momento', async () => {
    api()
    verApp('/nutricion')
    const enlaces = await screen.findAllByRole('link', { name: '+ Extra' })
    expect(enlaces[1]).toHaveAttribute('href', `/nutricion/registrar?momento=almuerzo&fecha=${hoyLocal()}`)
  })

  it('"Otros registros del día" lista los extras sin comida y permite borrarlos', async () => {
    const { llamadas } = api({ registro: f => regDia([reg({ uid: 'x9', nombre: 'Mate cocido' })], { fecha: f }) })
    verApp('/nutricion')
    expect(await screen.findByText('Otros registros del día')).toBeInTheDocument()
    expect(screen.getByText(/Mate cocido/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Mate cocido' }))
    await waitFor(() => expect(llamadasA(llamadas, 'DELETE', '/api/nutricion/registro/x9')).toHaveLength(1))
  })

  it('pasarse de la meta muestra el texto fijo con el color de aviso y no el de peligro', async () => {
    api({ registro: f => regDia([reg({ kcal: 2150 })], { fecha: f }) })
    verApp('/nutricion')
    const t = await screen.findByText('Pasaste tu meta de hoy por 150 kcal')
    expect(t.className).toContain('nutri-pasaste')
    expect(document.querySelector('.aviso--error, [class*="peligro"]')).toBeNull()
  })

  it('sin pasarse no aparece el texto', async () => {
    api({ registro: f => regDia([reg({ kcal: 900 })], { fecha: f }) })
    verApp('/nutricion')
    await screen.findByText(/900 de 2000 kcal/)
    expect(screen.queryByText(/Pasaste tu meta/)).not.toBeInTheDocument()
  })

  it('una persona bloqueada ve el registro sin anillo de metas', async () => {
    api({ perfil: perfil({ bloqueado: { motivo: 'condicion' }, objetivos: null }), registro: f => regDia([reg({ nombre: 'Mate cocido' })], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
    expect(await screen.findByText(/Mate cocido/)).toBeInTheDocument()
    expect(screen.queryByText(/ de \d+ kcal/)).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /Proteína/ })).not.toBeInTheDocument()
  })

  it('las flechas de día llegan a 7 días atrás y nunca pasan de hoy', async () => {
    const { llamadas } = api()
    verApp('/nutricion')
    expect(await screen.findByRole('button', { name: 'Día siguiente' })).toBeDisabled()
    for (let i = 0; i < 7; i++) await userEvent.click(await screen.findByRole('button', { name: 'Día anterior' }))
    expect(await screen.findByRole('button', { name: 'Día anterior' })).toBeDisabled()
    await waitFor(() => expect(llamadas.some(l => l.ruta === `/api/nutricion/registro?fecha=${sumarDias(hoyLocal(), -7)}`)).toBe(true))
    expect(llamadas.some(l => l.ruta.includes(sumarDias(hoyLocal(), -8)))).toBe(false)
    await userEvent.click(await screen.findByRole('button', { name: 'Día siguiente' }))
    expect(await screen.findByRole('button', { name: 'Día anterior' })).not.toBeDisabled()
  })

  it('un día pasado muestra el plan de esa semana solo si existe', async () => {
    const ayer = sumarDias(hoyLocal(), -1)
    api({ registro: f => regDia([], { fecha: f, plan_del_dia: f === ayer ? [comida('cena', { nombre: 'Cena de ayer' })] : null }) })
    verApp('/nutricion')
    await userEvent.click(await screen.findByRole('button', { name: 'Día anterior' }))
    expect(await screen.findByText('Cena de ayer')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    await waitFor(() => expect(screen.queryByText('Cena de ayer')).not.toBeInTheDocument())
    expect(screen.getByText(/Sin comidas armadas/)).toBeInTheDocument()
  })

  it('ninguna pantalla usa "dieta", "tratamiento", "mal" ni "exceso"', async () => {
    api({ registro: f => regDia([reg({ kcal: 2500 }), regPlan('almuerzo', { version_anterior: true })], { fecha: f }) })
    verApp('/nutricion')
    await screen.findByText(/Pasaste tu meta/)
    expect(document.body.textContent).not.toMatch(/\b(dieta|tratamiento|mal|exceso)\b/i)
  })
})

describe('Nutrición: registro sin plan', () => {
  const sinPlan = (extra: Partial<PerfilNutri>) => api({ perfil: perfil({ objetivos: null, ...extra }), registro: f => regDia([reg({ nombre: 'Mate cocido' })], { fecha: f, objetivos: null }) })
  const verRegistro = async () => {
    expect(await screen.findByRole('button', { name: '+ 250 ml' })).toBeInTheDocument()
    expect(screen.getByText('Otros registros del día')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /Proteína/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/ de \d+ kcal/)).not.toBeInTheDocument()
  }

  it('faltan datos: sigue el registro libre del día', async () => {
    sinPlan({ faltan: ['altura', 'peso'] })
    verApp('/nutricion')
    await verRegistro()
    expect(screen.getByRole('link', { name: 'Editar mis respuestas' })).toBeInTheDocument()
  })

  it('sin cuestionario: tarjeta "Empezar" y el registro libre', async () => {
    sinPlan({ datos: {}, faltan: ['cuestionario'] })
    verApp('/nutricion')
    expect(await screen.findByRole('link', { name: 'Empezar' })).toBeInTheDocument()
    await verRegistro()
  })

  it('el plan responde 409: bloqueo y registro libre', async () => {
    api({ plan: json(409, { error: 'bloqueado', motivo: 'condicion' }), registro: f => regDia([reg({ nombre: 'Mate cocido' })], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
    await verRegistro()
  })

  it('el plan responde 400 con faltantes: lista y registro libre', async () => {
    api({ plan: json(400, { error: 'Faltan datos', faltan: ['peso'] }), registro: f => regDia([reg({ nombre: 'Mate cocido' })], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText(/El peso/)).toBeInTheDocument()
    await verRegistro()
  })

  it('error genérico del plan: mensaje y registro libre', async () => {
    api({ plan: json(500, { error: 'Falló el armado' }), registro: f => regDia([reg({ nombre: 'Mate cocido' })], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByText('Falló el armado')).toBeInTheDocument()
    await verRegistro()
  })
})

describe('Nutrición: historial siempre a mano', () => {
  const casos: [string, PerfilNutri][] = [
    ['bloqueada', perfil({ bloqueado: { motivo: 'condicion' }, objetivos: null })],
    ['sin cuestionario', perfil({ datos: {}, objetivos: null, faltan: ['cuestionario'] })],
    ['con datos incompletos', perfil({ objetivos: null, faltan: ['altura', 'peso'] })],
  ]
  it.each(casos)('persona %s: ve el enlace a Historial y no el de compras', async (_n, p) => {
    api({ perfil: p, registro: f => regDia([], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    expect(await screen.findByRole('link', { name: 'Historial' })).toHaveAttribute('href', '/nutricion/historial')
    expect(screen.queryByRole('link', { name: 'Lista de compras' })).toBeNull()
  })

  it('el plan responde 409 (bloqueo): igual ve Historial', async () => {
    api({ plan: json(409, { error: 'bloqueado', motivo: 'condicion' }) })
    verApp('/nutricion')
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Historial' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lista de compras' })).toBeNull()
  })

  it('con plan, el enlace aparece una sola vez junto a la lista de compras', async () => {
    api()
    verApp('/nutricion')
    expect(await screen.findByRole('link', { name: 'Lista de compras' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Historial' })).toHaveLength(1)
  })
})

describe('Nutrición: diálogo de cambio', () => {
  it('mientras se elige una opción la casilla de la página queda deshabilitada y al cerrar vuelve el foco a "Cambiar"', async () => {
    let soltar!: () => void
    const espera = new Promise<void>(r => { soltar = r })
    const base = instalarApi(() => undefined)
    base.fetch.mockImplementation(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(entrada), 'http://localhost')
      const metodo = (init?.method ?? 'GET').toUpperCase()
      const json200 = (o: unknown) => new Response(JSON.stringify(o), { status: 200 })
      if (url.pathname === '/api/personas') return json200([{ id: 1, nombre: 'Yo', color: '#c6ff3d', avatar: '', creada: '2026-01-01T00:00:00.000Z' }])
      if (url.pathname === '/api/nutricion/perfil') return json200(perfil())
      if (url.pathname === '/api/nutricion/planes') return json200(plan())
      if (url.pathname === '/api/nutricion/cambios') return json200({ opciones: [OPCION] })
      if (url.pathname === '/api/nutricion/registro' && metodo === 'GET') return json200(regDia([], { fecha: url.searchParams.get('fecha')! }))
      if (url.pathname === '/api/nutricion/registro' && metodo === 'POST') { await espera; return json200(reg()) }
      return new Response('{}', { status: 404 })
    })
    verApp('/nutricion')
    const cambiar = (await screen.findAllByRole('button', { name: 'Cambiar' }))[1]
    await userEvent.click(cambiar)
    const dlg = await screen.findByRole('dialog')
    await userEvent.click(await within(dlg).findByRole('button', { name: /Elegir/ }))
    await waitFor(() => expect(screen.getAllByRole('checkbox', { name: 'Comí esto' })[0]).toBeDisabled())
    soltar()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Cambiar' })[1]).toHaveFocus())
  })
})

describe('Nutrición: "Registrar comida" siempre a mano', () => {
  const posts = (llamadas: { metodo: string; ruta: string; body: unknown }[]) => llamadas.filter(l => l.metodo === 'POST' && l.ruta === '/api/nutricion/registro')

  it('con plan, sin plan y bloqueada aparece "Registrar comida" con la fecha del día', async () => {
    for (const p of [perfil(), perfil({ bloqueado: { motivo: 'condicion' }, objetivos: null }), perfil({ datos: {}, objetivos: null, faltan: ['cuestionario'] })]) {
      api({ perfil: p, registro: f => regDia([], { fecha: f, objetivos: p.objetivos }) })
      const { unmount } = verApp('/nutricion')
      expect(await screen.findByRole('link', { name: 'Registrar comida' })).toHaveAttribute('href', `/nutricion/registrar?fecha=${hoyLocal()}`)
      unmount()
    }
  })

  it('una persona bloqueada registra una comida desde "Registrar comida" y vuelve a Hoy', async () => {
    const { llamadas } = api({ perfil: perfil({ bloqueado: { motivo: 'condicion' }, objetivos: null }), registro: f => regDia([], { fecha: f, objetivos: null }) })
    verApp('/nutricion')
    await userEvent.click(await screen.findByRole('link', { name: 'Registrar comida' }))
    await userEvent.click(await screen.findByRole('button', { name: /Arroz/ }))
    expect(screen.getByLabelText('Momento')).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(posts(llamadas)).toHaveLength(1))
    expect(posts(llamadas)[0].body).toEqual({ fecha: hoyLocal(), origen: 'alimento', alimento_id: 'arroz', cantidad: 1, unidad: 'porcion' })
    expect(await screen.findByRole('heading', { level: 2, name: 'Hoy' })).toBeInTheDocument()
  })

  it('en un día pasado "Registrar comida" y "+ Extra" llevan la fecha de ese día', async () => {
    const ayer = sumarDias(hoyLocal(), -1)
    api({ registro: f => regDia([], { fecha: f, plan_del_dia: f === ayer ? [comida('cena')] : null }) })
    verApp('/nutricion')
    await userEvent.click(await screen.findByRole('button', { name: 'Día anterior' }))
    expect(await screen.findByRole('link', { name: '+ Extra' })).toHaveAttribute('href', `/nutricion/registrar?momento=cena&fecha=${ayer}`)
    expect(screen.getByRole('link', { name: 'Registrar comida' })).toHaveAttribute('href', `/nutricion/registrar?fecha=${ayer}`)
  })

  it('abre en el día que llega por la URL si está dentro de los últimos 7 días', async () => {
    const hace3 = sumarDias(hoyLocal(), -3)
    const { llamadas } = api()
    verApp(`/nutricion?fecha=${hace3}`)
    expect(await screen.findByRole('heading', { level: 2, name: fechaLarga(hace3) })).toBeInTheDocument()
    expect(llamadas.some(l => l.ruta === `/api/nutricion/registro?fecha=${hace3}`)).toBe(true)
  })

  it('pasarse de la meta en un día pasado dice "de ese día"', async () => {
    api({ registro: f => regDia([reg({ kcal: 2150 })], { fecha: f }) })
    verApp('/nutricion')
    await screen.findByText('Pasaste tu meta de hoy por 150 kcal')
    await userEvent.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(await screen.findByText('Pasaste tu meta de ese día por 150 kcal')).toBeInTheDocument()
    expect(screen.queryByText(/Pasaste tu meta de hoy/)).not.toBeInTheDocument()
  })
})

describe('Nutrición: diálogo de cambio con error', () => {
  it('el error de registrar se muestra una sola vez, dentro del diálogo, y el foco no salta a "Cancelar"', async () => {
    api({ post: json(400, { error: 'No pudimos registrar el cambio' }) })
    verApp('/nutricion')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Cambiar' }))[1])
    const dlg = await screen.findByRole('dialog')
    const cancelar = within(dlg).getByRole('button', { name: 'Cancelar' })
    await waitFor(() => expect(cancelar).toHaveFocus())
    await userEvent.click(await within(dlg).findByRole('button', { name: /Elegir/ }))
    expect(await within(dlg).findByText('No pudimos registrar el cambio')).toBeInTheDocument()
    expect(screen.getAllByText('No pudimos registrar el cambio')).toHaveLength(1)
    expect(cancelar).not.toHaveFocus()
  })
})

describe('Nutrición: cambio de día a medianoche', () => {
  afterEach(() => { vi.useRealTimers() })
  const casiMedianoche = () => { const d = new Date(); d.setHours(23, 59, 0, 0); return d }

  it('si la persona no navegó, al volver a la app muestra el día nuevo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const antes = casiMedianoche()
    vi.setSystemTime(antes)
    const hoy = hoyLocal()
    const { llamadas } = api()
    verApp('/nutricion')
    expect(await screen.findByRole('heading', { level: 2, name: 'Hoy' })).toBeInTheDocument()
    vi.setSystemTime(new Date(antes.getTime() + 2 * 60000))
    const manana = sumarDias(hoy, 1)
    expect(hoyLocal()).toBe(manana)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(llamadas.some(l => l.ruta === `/api/nutricion/registro?fecha=${manana}`)).toBe(true))
    expect(await screen.findByRole('heading', { level: 2, name: 'Hoy' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Registrar comida' })).toHaveAttribute('href', `/nutricion/registrar?fecha=${manana}`)
  })

  it('si la persona eligió otro día, lo conserva', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const antes = casiMedianoche()
    vi.setSystemTime(antes)
    const ayer = sumarDias(hoyLocal(), -1)
    api()
    verApp('/nutricion')
    await userEvent.click(await screen.findByRole('button', { name: 'Día anterior' }))
    expect(await screen.findByRole('heading', { level: 2, name: fechaLarga(ayer) })).toBeInTheDocument()
    vi.setSystemTime(new Date(antes.getTime() + 2 * 60000))
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(await screen.findByRole('heading', { level: 2, name: fechaLarga(ayer) })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Registrar comida' })).toHaveAttribute('href', `/nutricion/registrar?fecha=${ayer}`)
  })
})
