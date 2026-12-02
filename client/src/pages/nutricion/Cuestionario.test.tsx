import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AlimentoCatalogo, DatosNutri, PerfilNutri } from '../../api/tipos'
import { instalarApi, verApp } from '../../test/utils'

const alim = (id: string, nombre: string, grupo: AlimentoCatalogo['grupo'], extra: Partial<AlimentoCatalogo> = {}): AlimentoCatalogo => ({
  id, nombre, grupo, por100: { kcal: 100, prot: 2, carb: 10, grasa: 1, fibra: 1 }, porcion: { texto: '1 porción', g: 100 }, paso_g: 10,
  tags: [], alergenos: [], carne: null, costo: 1, basico: false, fuente: 'usda', ...extra,
})
const CATALOGO: AlimentoCatalogo[] = [
  alim('arroz', 'Arroz', 'cereales', { basico: true }),
  alim('avena', 'Avena', 'cereales'),
  alim('pollo', 'Pollo', 'carnes', { basico: true, por100: { kcal: 160, prot: 25, carb: 0, grasa: 6, fibra: 0 } }),
  alim('lentejas', 'Lentejas', 'legumbres', { por100: { kcal: 110, prot: 9, carb: 20, grasa: 0.5, fibra: 8 } }),
  alim('tomate', 'Tomate', 'verduras', { basico: true }),
  alim('manzana', 'Manzana', 'frutas'),
]

const PERFIL_CUERPO = { altura_cm: 175 as number | null, edad: 30, fecha_nacimiento: null as string | null, sexo: 'hombre', actividad: 'moderado', objetivo: null }
const RESP_PERFIL = (p: object, peso: number | null) => ({ perfil: p, peso_kg: peso, fecha_peso: peso ? '2026-11-30' : null, calculos: null })

interface Op { datos?: DatosNutri; cuerpo?: typeof PERFIL_CUERPO; peso?: number | null; sugeridos?: number[] }

function api({ datos = {}, cuerpo = PERFIL_CUERPO, peso = 78, sugeridos = [0, 2, 4] }: Op = {}) {
  let guardados: DatosNutri = datos
  return instalarApi((metodo, url, body) => {
    const p = url.pathname
    const perfilNutri = (): PerfilNutri => ({ datos: guardados, objetivos: null, bloqueado: null, faltan: ['cuestionario'], desactualizado: false, dias_entreno_sugeridos: sugeridos })
    if (p === '/api/nutricion/perfil' && metodo === 'GET') return perfilNutri()
    if (p === '/api/nutricion/perfil' && metodo === 'PUT') { guardados = body as DatosNutri; return perfilNutri() }
    if (p === '/api/nutricion/catalogo') return CATALOGO
    if (p === '/api/perfil' && metodo === 'GET') return RESP_PERFIL(cuerpo, peso)
    if (p === '/api/perfil' && metodo === 'PUT') return RESP_PERFIL({ ...cuerpo, ...(body as object) }, peso)
    if (p === '/api/medidas' && metodo === 'POST') return { fecha: '2026-12-02', ...(body as object) }
    if (p === '/api/nutricion/planes' && metodo === 'POST') return { semana: '2026-11-30', dias: [], objetivos: { kcal: 2000, prot: 120, carb: 250, grasa: 60, agua_ml: 2700 } }
    return undefined
  })
}

const FIJO_AVISO = /Este es un plan orientativo armado con reglas generales/
const BLOQUEO = 'Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a'
const siguiente = () => screen.getByRole('button', { name: 'Siguiente' })
const ultimoPut = (llamadas: ReturnType<typeof api>['llamadas']) => [...llamadas].reverse().find(l => l.metodo === 'PUT' && l.ruta === '/api/nutricion/perfil')!.body as DatosNutri

/** Tilda "Entiendo" y contesta que No a las preguntas de salud que se ven. */
async function aceptarYNegar() {
  await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
  for (const g of screen.getAllByRole('group')) await userEvent.click(within(g).getByRole('radio', { name: 'No' }))
}

async function abrir(paso?: number, op: Op = {}) {
  const r = api({ ...op, datos: { ...(op.datos ?? {}), ...(paso === undefined ? {} : { paso }) } })
  verApp('/nutricion/cuestionario')
  await screen.findByRole('progressbar', { name: 'Avance' })
  return r
}

describe('Cuestionario: aviso y bloqueo', () => {
  it('sin tildar "Entiendo" no se puede avanzar', async () => {
    await abrir()
    expect(screen.getByText(FIJO_AVISO)).toBeInTheDocument()
    expect(siguiente()).toBeDisabled()
    await aceptarYNegar()
    expect(siguiente()).toBeEnabled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    expect(siguiente()).toBeDisabled()
  })

  it('al tildar "Entiendo" guarda aviso_aceptado como fecha ISO', async () => {
    const { llamadas } = await abrir()
    await aceptarYNegar()
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Objetivo' })
    expect(ultimoPut(llamadas).aviso_aceptado).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('"Sí" en la condición muestra el texto de bloqueo y guarda las respuestas', async () => {
    const { llamadas } = await abrir()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Sí' }))
    await userEvent.click(siguiente())
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
    expect(ultimoPut(llamadas).condicion).toBe(true)
    expect(screen.queryByRole('button', { name: 'Siguiente' })).not.toBeInTheDocument()
  })

  it('la pregunta de embarazo solo aparece si el perfil dice mujer', async () => {
    await abrir()
    expect(screen.queryByText(/embarazada/)).not.toBeInTheDocument()
  })

  it('mujer: responde embarazo "Sí" y queda bloqueada', async () => {
    await abrir(undefined, { cuerpo: { ...PERFIL_CUERPO, sexo: 'mujer' } })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    await userEvent.click(within(screen.getByRole('group', { name: /diabetes/ })).getByRole('radio', { name: 'No' }))
    const grupo = screen.getByRole('group', { name: /embarazada/ })
    await userEvent.click(within(grupo).getByRole('radio', { name: 'Sí' }))
    await userEvent.click(siguiente())
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
  })

  it('menor de 18 en el perfil queda bloqueado', async () => {
    await abrir(undefined, { cuerpo: { ...PERFIL_CUERPO, edad: 16 } })
    await aceptarYNegar()
    await userEvent.click(siguiente())
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
  })
})

describe('Cuestionario: preguntas de salud obligatorias', () => {
  it('sin responder la condición no se puede avanzar aunque esté tildado Entiendo', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    expect(siguiente()).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: 'No' }))
    expect(siguiente()).toBeEnabled()
  })

  it('mujer: también hay que responder embarazo', async () => {
    await abrir(undefined, { cuerpo: { ...PERFIL_CUERPO, sexo: 'mujer' } })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    await userEvent.click(within(screen.getByRole('group', { name: /diabetes/ })).getByRole('radio', { name: 'No' }))
    expect(siguiente()).toBeDisabled()
    await userEvent.click(within(screen.getByRole('group', { name: /embarazada/ })).getByRole('radio', { name: 'No' }))
    expect(siguiente()).toBeEnabled()
  })

  it('sexo desconocido: el embarazo es obligatorio en el paso 2 si elige mujer', async () => {
    await abrir(2, { cuerpo: { ...PERFIL_CUERPO, sexo: null as unknown as string } })
    await userEvent.selectOptions(screen.getByLabelText('Sexo'), 'mujer')
    await userEvent.click(siguiente())
    expect(await screen.findByRole('alert')).toHaveTextContent(/embarazo/)
    await userEvent.click(within(screen.getByRole('group', { name: /embarazada/ })).getByRole('radio', { name: 'No' }))
    await userEvent.click(siguiente())
    expect(await screen.findByRole('heading', { name: 'Restricciones' })).toBeInTheDocument()
  })
})

describe('Cuestionario: agua y errores al armar', () => {
  it('sin editar el agua no se guarda ninguna sugerencia', async () => {
    const { llamadas } = await abrir(2)
    const peso = screen.getByLabelText(/Peso/)
    await userEvent.clear(peso)
    await userEvent.type(peso, '60')
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Restricciones' })
    expect(ultimoPut(llamadas).agua_ml ?? null).toBeNull()
  })

  it('en el paso 8 sugiere 35 ml por kg del peso nuevo y lo editado se manda', async () => {
    const { llamadas } = await abrir(2)
    const peso = screen.getByLabelText(/Peso/)
    await userEvent.clear(peso)
    await userEvent.type(peso, '60')
    for (const h of ['Restricciones', 'Alimentos que conseguís', 'Comidas por día', 'Tiempo y presupuesto', 'Entrenamiento', 'Agua y resumen']) {
      await userEvent.click(siguiente())
      await screen.findByRole('heading', { name: h })
      if (h === 'Entrenamiento') await userEvent.click(screen.getByRole('button', { name: 'Tarde' }))
    }
    const agua = screen.getByLabelText(/Agua/)
    expect(agua).toHaveValue(2100)
    await userEvent.clear(agua)
    expect(agua).toHaveValue(null)
    await userEvent.type(agua, '2500')
    await userEvent.click(screen.getByRole('button', { name: 'Armar mi plan' }))
    await waitFor(() => expect(llamadas.some(l => l.ruta === '/api/nutricion/planes')).toBe(true))
    expect(ultimoPut(llamadas).agua_ml).toBe(2500)
  })

  it('la pantalla de bloqueo no ofrece "Armar mi plan"', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Entiendo' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Sí' }))
    await userEvent.click(siguiente())
    await screen.findByText(BLOQUEO)
    expect(screen.queryByRole('button', { name: 'Armar mi plan' })).not.toBeInTheDocument()
  })

  async function armarConError(estado: number, cuerpo: object) {
    const base = api({ datos: { paso: 8 } })
    const original = base.fetch.getMockImplementation()!
    base.fetch.mockImplementation(async (e: RequestInfo | URL, i?: RequestInit) =>
      String(e).endsWith('/nutricion/planes') ? new Response(JSON.stringify(cuerpo), { status: estado }) : original(e, i))
    verApp('/nutricion/cuestionario')
    await screen.findByRole('progressbar', { name: 'Avance' })
    await userEvent.click(screen.getByRole('button', { name: 'Armar mi plan' }))
  }

  it('un 400 al armar muestra el mensaje y lo que falta', async () => {
    await armarConError(400, { error: 'Faltan datos para armar el plan', faltan: ['altura'] })
    expect(await screen.findByRole('alert')).toHaveTextContent(/Faltan datos para armar el plan.*altura/)
  })

  it('un 409 al armar muestra la pantalla de bloqueo', async () => {
    await armarConError(409, { error: BLOQUEO, motivo: 'condicion' })
    expect(await screen.findByText(BLOQUEO)).toBeInTheDocument()
  })
})

describe('Cuestionario: borrador y pasos', () => {
  it('cada "Siguiente" guarda el borrador con el paso', async () => {
    const { llamadas } = await abrir(1, { datos: { aviso_aceptado: '2026-12-01T10:00:00.000Z' } })
    await userEvent.click(screen.getByRole('button', { name: 'Mantener' }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Tus datos' })
    expect(ultimoPut(llamadas)).toMatchObject({ objetivo: 'mantener', paso: 2, aviso_aceptado: '2026-12-01T10:00:00.000Z' })
  })

  it('al volver se retoma en el paso guardado', async () => {
    await abrir(3)
    expect(await screen.findByRole('heading', { name: 'Restricciones' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Avance' })).toHaveAttribute('aria-valuenow', '3')
  })

  it('con ?paso=0 abre en el primer paso aunque haya otro guardado', async () => {
    api({ datos: { paso: 8, completo: true, aviso_aceptado: '2026-12-01T10:00:00.000Z', condicion: false } })
    verApp('/nutricion/cuestionario?paso=0')
    await screen.findByRole('progressbar', { name: 'Avance' })
    expect(screen.getByText('Paso 1 de 9')).toBeInTheDocument()
  })

  it('"Atrás" vuelve al paso anterior', async () => {
    await abrir(3)
    await userEvent.click(screen.getByRole('button', { name: 'Atrás' }))
    expect(await screen.findByRole('heading', { name: 'Tus datos' })).toBeInTheDocument()
  })

  it('bajar grasa pide ritmo y lo guarda', async () => {
    const { llamadas } = await abrir(1)
    await userEvent.click(screen.getByRole('button', { name: 'Bajar grasa' }))
    await userEvent.click(screen.getByRole('button', { name: /Moderado/ }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Tus datos' })
    expect(ultimoPut(llamadas)).toMatchObject({ objetivo: 'bajar_grasa', ritmo: 0.5 })
  })
})

describe('Cuestionario: datos del cuerpo', () => {
  it('si faltan altura y peso los pide y los guarda con las rutas de Progreso', async () => {
    const { llamadas } = await abrir(2, { cuerpo: { ...PERFIL_CUERPO, altura_cm: null }, peso: null })
    await userEvent.click(siguiente())
    expect(await screen.findByRole('alert')).toHaveTextContent(/altura/i)
    await userEvent.type(screen.getByLabelText(/Altura/), '168')
    await userEvent.type(screen.getByLabelText(/Peso/), '72,5')
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Restricciones' })
    const put = llamadas.find(l => l.metodo === 'PUT' && l.ruta === '/api/perfil')!
    expect(put.body).toEqual({ altura_cm: 168 })
    const post = llamadas.find(l => l.metodo === 'POST' && l.ruta === '/api/medidas')!
    expect(post.body).toMatchObject({ peso_kg: 72.5 })
  })

  it('con fecha de nacimiento guardada, editar la edad la borra para que mande la edad nueva', async () => {
    const { llamadas } = await abrir(2, { cuerpo: { ...PERFIL_CUERPO, edad: 36, fecha_nacimiento: '1990-01-15' } })
    expect(screen.getByText(/sale de tu fecha de nacimiento/)).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText(/Edad/))
    await userEvent.type(screen.getByLabelText(/Edad/), '40')
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Restricciones' })
    const put = llamadas.find(l => l.metodo === 'PUT' && l.ruta === '/api/perfil')!
    expect(put.body).toEqual({ edad: 40, fecha_nacimiento: null })
  })

  it('con fecha de nacimiento y la edad sin tocar, no borra la fecha', async () => {
    const { llamadas } = await abrir(2, { cuerpo: { ...PERFIL_CUERPO, edad: 36, fecha_nacimiento: '1990-01-15' } })
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Restricciones' })
    expect(llamadas.some(l => l.ruta === '/api/perfil' && l.metodo === 'PUT')).toBe(false)
  })

  it('si no falta nada no toca las rutas de Progreso', async () => {
    const { llamadas } = await abrir(2)
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Restricciones' })
    expect(llamadas.some(l => l.ruta === '/api/perfil' && l.metodo === 'PUT')).toBe(false)
    expect(llamadas.some(l => l.ruta === '/api/medidas' && l.metodo === 'POST')).toBe(false)
  })
})

describe('Cuestionario: restricciones y alimentos', () => {
  it('guarda restricciones, alergias y "no como"', async () => {
    const { llamadas } = await abrir(3)
    await userEvent.click(screen.getByRole('button', { name: 'Vegetariano' }))
    await userEvent.click(screen.getByRole('button', { name: 'Maní' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cerdo' }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Alimentos que conseguís' })
    expect(ultimoPut(llamadas)).toMatchObject({ restricciones: ['vegetariano'], alergias: ['mani'], no_como: ['cerdo'], paso: 4 })
  })

  it('"No me gusta" busca en el catálogo y agrega el alimento', async () => {
    const { llamadas } = await abrir(3)
    await userEvent.type(screen.getByRole('searchbox', { name: 'No me gusta' }), 'toma')
    await userEvent.click(await screen.findByRole('button', { name: 'Agregar Tomate' }))
    expect(screen.getByRole('button', { name: 'Quitar Tomate' })).toBeInTheDocument()
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Alimentos que conseguís' })
    expect(ultimoPut(llamadas).no_me_gusta).toEqual(['tomate'])
  })

  it('"Solo lo básico" deja tildados solo los básicos', async () => {
    await abrir(4, { datos: { disponibles: ['avena', 'manzana'] } })
    expect(screen.getByRole('checkbox', { name: /Avena/ })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Solo lo básico' }))
    for (const n of ['Arroz', 'Pollo', 'Tomate']) expect(screen.getByRole('checkbox', { name: new RegExp(n) })).toBeChecked()
    for (const n of ['Avena', 'Lentejas', 'Manzana']) expect(screen.getByRole('checkbox', { name: new RegExp(n) })).not.toBeChecked()
  })

  it('"Todo el grupo" tilda el grupo entero', async () => {
    await abrir(4, { datos: { disponibles: ['pollo'] } })
    const grupo = screen.getByRole('group', { name: 'Cereales' })
    await userEvent.click(within(grupo).getByRole('button', { name: /Todo el grupo/ }))
    expect(within(grupo).getByRole('checkbox', { name: /Avena/ })).toBeChecked()
    expect(within(grupo).getByRole('checkbox', { name: /Arroz/ })).toBeChecked()
  })

  it('sin ningún alimento con proteína no deja avanzar', async () => {
    await abrir(4, { datos: { disponibles: ['arroz', 'tomate'] } })
    expect(siguiente()).toBeDisabled()
    expect(screen.getByText(/al menos un alimento con proteína/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /Lentejas/ }))
    expect(siguiente()).toBeEnabled()
  })
})

describe('Cuestionario: comidas, tiempo, entrenamiento y resumen', () => {
  it('por defecto: desayuno, almuerzo, merienda y cena; exige 3 a 6 con al menos 2 comidas principales', async () => {
    const { llamadas } = await abrir(5)
    for (const n of ['Desayuno', 'Almuerzo', 'Merienda', 'Cena']) expect(screen.getByRole('checkbox', { name: n })).toBeChecked()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Desayuno' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Cena' }))
    expect(siguiente()).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Cena' }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Tiempo y presupuesto' })
    expect(ultimoPut(llamadas).momentos).toEqual(['almuerzo', 'merienda', 'cena'])
  })

  it('tiempo y presupuesto se guardan', async () => {
    const { llamadas } = await abrir(6)
    await userEvent.click(screen.getByRole('button', { name: /Casi nada/ }))
    await userEvent.click(screen.getByRole('button', { name: /Ajustado/ }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Entrenamiento' })
    expect(ultimoPut(llamadas)).toMatchObject({ tiempo: 10, presupuesto: 1 })
  })

  it('el entrenamiento viene precargado con dias_entreno_sugeridos', async () => {
    const { llamadas } = await abrir(7, { sugeridos: [0, 2, 4] })
    for (const n of ['Lunes', 'Miércoles', 'Viernes']) expect(screen.getByRole('button', { name: n })).toHaveAttribute('aria-pressed', 'true')
    for (const n of ['Martes', 'Jueves', 'Sábado', 'Domingo']) expect(screen.getByRole('button', { name: n })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Tarde' }))
    await userEvent.click(siguiente())
    await screen.findByRole('heading', { name: 'Agua y resumen' })
    expect(ultimoPut(llamadas).entreno).toEqual({ dias: [0, 2, 4], momento: 'tarde' })
  })

  it('"Armar mi plan" guarda, hace POST /planes y navega a /nutricion', async () => {
    const { llamadas } = await abrir(8, { datos: { objetivo: 'mantener', momentos: ['desayuno', 'almuerzo', 'cena'], disponibles: ['pollo'] } })
    expect(screen.getByLabelText(/Agua/)).toHaveValue(2730)
    await userEvent.click(screen.getByRole('button', { name: 'Armar mi plan' }))
    await waitFor(() => expect(llamadas.some(l => l.metodo === 'POST' && l.ruta === '/api/nutricion/planes')).toBe(true))
    const post = llamadas.find(l => l.ruta === '/api/nutricion/planes')!
    // Regenera siempre: si ya había un plan esta semana, se rearma con las respuestas nuevas.
    expect(post.body).toEqual({ semana: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), regenerar: true })
    expect(ultimoPut(llamadas)).toMatchObject({ paso: 8, agua_ml: null, completo: true })
    // La pantalla de Nutrición llega en otra tarea: acá basta con que el asistente se haya ido.
    await waitFor(() => expect(screen.queryByRole('progressbar', { name: 'Avance' })).not.toBeInTheDocument())
  })
})

describe('Cuestionario: lenguaje', () => {
  it('en ningún paso aparecen "dieta" ni "tratamiento"', async () => {
    await abrir(0)
    const malas = /dieta|tratamiento/i
    for (let paso = 0; paso <= 8; paso++) {
      expect(document.body.textContent ?? '').not.toMatch(malas)
      if (paso === 8) break
      if (paso === 0) await aceptarYNegar()
      if (paso === 1) await userEvent.click(screen.getByRole('button', { name: 'Mantener' }))
      if (paso === 7) await userEvent.click(screen.getByRole('button', { name: 'Tarde' }))
      if (paso === 4) await userEvent.click(screen.getByRole('button', { name: 'Solo lo básico' }))
      await waitFor(() => expect(siguiente()).toBeEnabled())
      await userEvent.click(siguiente())
      await waitFor(() => expect(screen.getByRole('progressbar', { name: 'Avance' })).toHaveAttribute('aria-valuenow', String(paso + 1)))
    }
  })
})
