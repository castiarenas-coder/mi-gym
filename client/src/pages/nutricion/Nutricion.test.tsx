import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComidaPlan, CreditoFoto, DiaPlan, PerfilNutri, PlanNutri, RecetaDetalle } from '../../api/tipos'
import { lunesDe } from '../../api/nutricion'
import { hoyLocal } from '../../lib/formato'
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
  kcal: 500, prot: 30, carb: 60, grasa: 15, marca: false, ...extra,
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
  { id: 'f-almuerzo', autor: '<b>Ana</b> Pérez', licencia: 'CC BY 4.0', licencia_url: 'https://creativecommons.org/licenses/by/4.0/', original_url: 'https://commons.wikimedia.org/x' },
  { id: 'f-desayuno', autor: 'Luis', licencia: 'CC0', licencia_url: 'javascript:alert(1)', original_url: 'https://commons.wikimedia.org/y' },
]

const json = (estado: number, cuerpo: object) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

interface Op { perfil?: PerfilNutri; plan?: PlanNutri | Response; receta?: RecetaDetalle | null }
function api(op: Op = {}) {
  return instalarApi((metodo, url) => {
    const p = url.pathname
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
    api({ plan: plan({ dias: [0, 1, 2, 3, 4, 5, 6].map(i => dia(i, fechaDe(i) === hoyLocal() ? { kcal: 1850 } : {})) }) })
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
  })

  it('sin receta en el catálogo (404) se muestra igual, sin pasos', async () => {
    api({ receta: null })
    verApp(ruta)
    expect(await screen.findByText('1 taza')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Hervir el arroz.')).not.toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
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
  })

  it('Ajustes enlaza a Créditos de fotos', async () => {
    api()
    verApp('/ajustes')
    const enlace = await screen.findByRole('link', { name: 'Créditos de fotos' })
    expect(enlace).toHaveAttribute('href', '/ajustes/creditos-fotos')
  })
})
