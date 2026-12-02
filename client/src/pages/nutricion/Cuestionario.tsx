import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ErrorApi } from '../../api/cliente'
import { lunesDe, useArmarPlan, useCatalogoNutri, useGuardarNutriPerfil, useNutriPerfil } from '../../api/nutricion'
import { useGuardarMedida, useGuardarPerfil, usePerfil } from '../../api/progreso'
import type { AlimentoCatalogo, DatosNutri, MomentoComida, Perfil, PerfilNutri, RespuestaPerfil } from '../../api/tipos'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { AVISO, BLOQUEO, MOMENTOS_DEFECTO, momentosValidos, tieneProteina } from './pasos/comun'
import { Paso0Aviso } from './pasos/Paso0Aviso'
import { Paso1Objetivo, necesitaRitmo } from './pasos/Paso1Objetivo'
import { Paso2Cuerpo, type Cuerpo } from './pasos/Paso2Cuerpo'
import { Paso3Restricciones } from './pasos/Paso3Restricciones'
import { Paso4Alimentos } from './pasos/Paso4Alimentos'
import { Paso5Comidas } from './pasos/Paso5Comidas'
import { Paso6Tiempo } from './pasos/Paso6Tiempo'
import { Paso7Entreno } from './pasos/Paso7Entreno'
import { Paso8Resumen } from './pasos/Paso8Resumen'

const ULTIMO = 8

const aNumero = (t: string): number | null => {
  const n = Number(t.trim().replace(',', '.'))
  return t.trim() !== '' && Number.isFinite(n) ? n : null
}
const dos = (n: number) => String(n).padStart(2, '0')
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}` }

/** Rellena con valores razonables lo que la persona todavía no eligió. */
function conDefectos(d: DatosNutri, sugeridos: number[], catalogo: AlimentoCatalogo[]): DatosNutri {
  return {
    ...d,
    momentos: d.momentos ?? ([...MOMENTOS_DEFECTO] as MomentoComida[]),
    entreno: d.entreno ?? { dias: sugeridos, momento: null },
    disponibles: d.disponibles ?? catalogo.filter(a => a.basico && !a.retirado).map(a => a.id),
    tiempo: d.tiempo === undefined ? 30 : d.tiempo,
    presupuesto: d.presupuesto ?? 2,
  }
}

interface Props { nutri: PerfilNutri; cuerpoInicial: RespuestaPerfil; catalogo: AlimentoCatalogo[] }

function Asistente({ nutri, cuerpoInicial, catalogo }: Props) {
  const navigate = useNavigate()
  // ?paso=0 abre en el primer paso (por ejemplo, para responder embarazo o lactancia) aunque haya otro guardado.
  const [params] = useSearchParams()
  const pasoPedido = params.get('paso') === '0' ? 0 : null
  const guardar = useGuardarNutriPerfil()
  const guardarPerfil = useGuardarPerfil()
  const guardarMedida = useGuardarMedida()
  const armar = useArmarPlan()

  const p0 = cuerpoInicial.perfil
  const [datos, setDatos] = useState<DatosNutri>(() => conDefectos(nutri.datos, nutri.dias_entreno_sugeridos, catalogo))
  const [paso, setPaso] = useState(() => pasoPedido ?? Math.min(Math.max(nutri.datos.paso ?? 0, 0), ULTIMO))
  const [cuerpo, setCuerpo] = useState<Cuerpo>({
    altura: p0.altura_cm === null ? '' : String(p0.altura_cm),
    edad: p0.edad === null ? '' : String(p0.edad),
    sexo: p0.sexo ?? '',
    actividad: p0.actividad ?? '',
    peso: cuerpoInicial.peso_kg === null ? '' : String(cuerpoInicial.peso_kg),
  })
  const [bloqueado, setBloqueado] = useState(!!nutri.bloqueado)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // El agua sugerida sigue al peso actual hasta que la persona la edita; sin editar se manda null (el motor usa 35 ml por kg).
  const [aguaEditada, setAguaEditada] = useState(nutri.datos.agua_ml != null)

  const cambiar = (parcial: Partial<DatosNutri>) => setDatos(d => ({ ...d, ...parcial }))
  const cambiarCuerpo = (parcial: Partial<Cuerpo>) => setCuerpo(c => ({ ...c, ...parcial }))

  const pesoNum = aNumero(cuerpo.peso)
  const aguaSugerida = pesoNum ? Math.round(pesoNum * 35) : null
  const datosFinales = (): DatosNutri => ({ ...datos, agua_ml: aguaEditada ? (datos.agua_ml ?? null) : null })
  const faltaEmbarazo = (p0.sexo === 'mujer' || cuerpo.sexo === 'mujer') && datos.embarazo === undefined

  // Pasos con un requisito claro: el botón queda apagado y el aviso explica por qué.
  const puedeAvanzar =
    paso === 0 ? !!datos.aviso_aceptado && datos.condicion !== undefined && !(p0.sexo === 'mujer' && datos.embarazo === undefined)
    : paso === 4 ? catalogo.some(a => (datos.disponibles ?? []).includes(a.id) && tieneProteina(a))
    : paso === 5 ? momentosValidos(datos.momentos ?? [])
    : true

  function validar(): string | null {
    if (paso === 1) {
      if (!datos.objetivo) return 'Elegí un objetivo.'
      if (necesitaRitmo(datos.objetivo) && !datos.ritmo) return 'Elegí un ritmo.'
    }
    if (paso === 2) {
      if (faltaEmbarazo) return 'Respondé la pregunta sobre embarazo o lactancia.'
      const falta: string[] = []
      const a = aNumero(cuerpo.altura), e = aNumero(cuerpo.edad), w = aNumero(cuerpo.peso)
      if (a === null || a < 50 || a > 250) falta.push('la altura')
      if (e === null || e < 10 || e > 100) falta.push('la edad')
      if (w === null || w < 20 || w > 400) falta.push('el peso')
      if (!cuerpo.sexo) falta.push('el sexo')
      if (!cuerpo.actividad) falta.push('la actividad física')
      if (falta.length) return `Completá ${falta.join(', ')}.`
    }
    if (paso === 7 && (datos.entreno?.dias.length ?? 0) > 0 && !datos.entreno?.momento) return 'Elegí en qué momento entrenás.'
    return null
  }

  /** Guarda en Progreso lo que cambió (o faltaba): así su calculadora queda al día. */
  async function guardarCuerpo() {
    const cambios: Partial<Perfil> = {}
    const a = aNumero(cuerpo.altura), e = aNumero(cuerpo.edad)
    if (a !== null && a !== p0.altura_cm) cambios.altura_cm = a
    if (e !== null && Math.round(e) !== p0.edad) {
      cambios.edad = Math.round(e)
      // Con fecha de nacimiento, el servidor calcula la edad desde ella e ignora la escrita: se borra la fecha.
      if (p0.fecha_nacimiento) cambios.fecha_nacimiento = null
    }
    if (cuerpo.sexo && cuerpo.sexo !== p0.sexo) cambios.sexo = cuerpo.sexo as Perfil['sexo']
    if (cuerpo.actividad && cuerpo.actividad !== p0.actividad) cambios.actividad = cuerpo.actividad as Perfil['actividad']
    if (Object.keys(cambios).length) await guardarPerfil.mutateAsync(cambios)
    const w = aNumero(cuerpo.peso)
    if (w !== null && w !== cuerpoInicial.peso_kg) await guardarMedida.mutateAsync({ fecha: hoy(), peso_kg: w })
  }

  const hayBloqueo = () => {
    const edad = aNumero(cuerpo.edad)
    return !!datos.condicion || (cuerpo.sexo === 'mujer' && !!datos.embarazo) || (edad !== null && edad < 18)
  }

  async function alSiguiente() {
    const problema = validar()
    if (problema) { setError(problema); return }
    setError(null)
    setOcupado(true)
    try {
      if (paso === 2) await guardarCuerpo()
      const sig = Math.min(paso + 1, ULTIMO)
      const perfil = await guardar.mutateAsync({ ...datosFinales(), paso: sig })
      if ((paso === 0 || paso === 2) && (hayBloqueo() || perfil.bloqueado)) { setBloqueado(true); return }
      setPaso(sig)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setOcupado(false)
    }
  }

  async function alArmar() {
    setError(null)
    setOcupado(true)
    try {
      // completo: la persona terminó el cuestionario; recién ahí el servidor arma planes.
      await guardar.mutateAsync({ ...datosFinales(), paso: ULTIMO, completo: true })
      await armar.mutateAsync(lunesDe(new Date()))
      navigate('/nutricion')
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 409) { setBloqueado(true); return }
      const faltan = e instanceof ErrorApi && Array.isArray(e.cuerpo?.faltan) ? ` Falta: ${(e.cuerpo.faltan as string[]).join(', ')}.` : ''
      setError(`${e instanceof Error ? e.message : 'No se pudo armar el plan.'}${faltan}`)
    } finally {
      setOcupado(false)
    }
  }

  if (bloqueado) {
    return (
      <div className="pagina nutri-asistente">
        <CabeceraPagina titulo="Armá tu plan" />
        <section className="tarjeta nutri-paso">
          <p className="aviso aviso--suave" role="status">{BLOQUEO}</p>
          <p className="nutri-ayuda">{AVISO}</p>
          <div className="nutri-acciones">
            <Link to="/nutricion" className="boton boton--principal">Volver a Nutrición</Link>
            <button type="button" className="boton boton--secundario" onClick={() => { setBloqueado(false); setPaso(0) }}>Editar mis respuestas</button>
          </div>
        </section>
      </div>
    )
  }

  const base = { datos, cambiar }
  const preguntaEmbarazo = p0.sexo === 'mujer'
  return (
    <div className="pagina nutri-asistente">
      <CabeceraPagina titulo="Armá tu plan" />
      <div className="nutri-avance" role="progressbar" aria-label="Avance" aria-valuemin={0} aria-valuemax={ULTIMO} aria-valuenow={paso} aria-valuetext={`Paso ${paso + 1} de ${ULTIMO + 1}`}>
        <div className="nutri-avance__relleno" style={{ width: `${((paso + 1) / (ULTIMO + 1)) * 100}%` }} />
      </div>
      <p className="nutri-ayuda">Paso {paso + 1} de {ULTIMO + 1}</p>
      <section className="tarjeta nutri-paso">
        {paso === 0 && <Paso0Aviso {...base} preguntaEmbarazo={preguntaEmbarazo} />}
        {paso === 1 && <Paso1Objetivo {...base} />}
        {paso === 2 && <Paso2Cuerpo {...base} cuerpo={cuerpo} cambiarCuerpo={cambiarCuerpo} preguntarEmbarazo={!preguntaEmbarazo} conFechaNacimiento={!!p0.fecha_nacimiento} />}
        {paso === 3 && <Paso3Restricciones {...base} catalogo={catalogo} />}
        {paso === 4 && <Paso4Alimentos {...base} catalogo={catalogo} />}
        {paso === 5 && <Paso5Comidas {...base} />}
        {paso === 6 && <Paso6Tiempo {...base} />}
        {paso === 7 && <Paso7Entreno {...base} />}
        {paso === 8 && <Paso8Resumen datos={datos} cambiar={cambiar} aguaSugerida={aguaSugerida} aguaEditada={aguaEditada} editarAgua={v => { setAguaEditada(true); cambiar({ agua_ml: v }) }} cuerpo={cuerpo} catalogo={catalogo} />}
        {error && <p className="aviso aviso--error" role="alert">{error}</p>}
        <div className="nutri-acciones">
          {paso > 0 && <button type="button" className="boton boton--secundario" disabled={ocupado} onClick={() => { setError(null); setPaso(paso - 1) }}>Atrás</button>}
          {paso < ULTIMO
            ? <button type="button" className="boton boton--principal" disabled={!puedeAvanzar || ocupado} onClick={alSiguiente}>Siguiente</button>
            : <button type="button" className="boton boton--principal" disabled={ocupado} onClick={alArmar}>Armar mi plan</button>}
        </div>
      </section>
    </div>
  )
}

export function Cuestionario() {
  const nutri = useNutriPerfil()
  const cuerpo = usePerfil()
  const catalogo = useCatalogoNutri()
  if (nutri.isError || cuerpo.isError || catalogo.isError) return <p className="aviso aviso--error" role="alert">No pudimos cargar el cuestionario. Probá de nuevo en un rato.</p>
  if (!nutri.data || !cuerpo.data || !catalogo.data) return <p className="aviso">Cargando…</p>
  return <Asistente nutri={nutri.data} cuerpoInicial={cuerpo.data} catalogo={catalogo.data} />
}
