import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Pause, Play, Square } from 'lucide-react'
import { useImportarCarreras } from '../../api/carreras'
import { ConfirmarDialogo } from '../../components/ConfirmarDialogo'
import { usePersonaActiva } from '../../app/PersonaContext'
import { personaDeLaCarrera } from '../../lib/carreraPersona'
import { reloj } from '../../lib/formato'
import { puente, usePuente, type EstadoNativo } from '../../lib/nativo'
import { distancia, ritmo } from '../../lib/ritmo'

const TIPO_INTERVALO: Record<NonNullable<EstadoNativo['intervalo']>['tipo'], string> = {
  caminar: 'Caminá', correr: 'Corré', suave: 'Suave', rapido: 'Rápido',
}

/** Pantalla de la carrera en vivo: todo viene del puente nativo, que es quien mide; acá solo se lee cada segundo. */
export function CarreraEnCurso() {
  const pu = usePuente()
  const navigate = useNavigate()
  const importar = useImportarCarreras()
  const { persona, personas } = usePersonaActiva()
  const [guardando, setGuardando] = useState(false)
  const [est, setEst] = useState<EstadoNativo | null>(() => puente()?.estado() ?? null)
  const [confirmando, setConfirmando] = useState(false)
  const finalizando = useRef(false)

  const leer = useCallback(() => {
    if (finalizando.current) return
    const p = puente()
    if (p) setEst(p.estado())
  }, [])

  useEffect(() => {
    if (!pu) return
    leer()
    const reloj1s = window.setInterval(leer, 1000)
    const alVolver = () => { if (document.visibilityState === 'visible') leer() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { window.clearInterval(reloj1s); document.removeEventListener('visibilitychange', alVolver) }
  }, [pu, leer])

  /** Trae el archivo que dejó el servicio nativo y abre el resumen; si no se guardó, vuelve a Correr con el motivo. */
  const finalizar = (uid: string | null) => {
    if (finalizando.current) return
    finalizando.current = true
    setConfirmando(false)
    setGuardando(true)
    const volver = (aviso?: 'descartada' | 'no_guardada' | 'otra_persona', nombre?: string) => navigate('/correr', { replace: true, state: aviso ? { aviso, nombre } : undefined })
    if (!uid) { volver(); return }
    importar.mutate(undefined, {
      onSuccess: r => {
        const hecha = r.importadas.find(x => x.uid === uid)
        const dueña = personaDeLaCarrera()
        if (hecha && dueña !== null && dueña !== persona.id) volver('otra_persona', personas.find(p => p.id === dueña)?.nombre)
        else if (hecha) navigate(`/correr/${hecha.id}`, { replace: true })
        else volver(r.descartadas.includes(uid) ? 'descartada' : 'no_guardada')
      },
      onError: () => volver('no_guardada'),
    })
  }

  const fase = est?.fase
  const idEst = est?.id ?? null
  useEffect(() => {
    if (finalizando.current) return
    if (fase === 'inactiva') navigate('/correr', { replace: true })
    else if (fase === 'terminada') finalizar(idEst)
    // finalizar solo usa refs y navigate: no hace falta volver a correr el efecto por él.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fase, idEst])

  if (!pu || !est) {
    return (
      <div className="pagina">
        <Link to="/correr" className="volver">Volver a Correr</Link>
        <p className="aviso">Esta pantalla funciona con la app de Rumbo Fit en el celular.</p>
      </div>
    )
  }

  const accion = (que: 'pausar' | 'reanudar') => { puente()?.[que](); leer() }
  const terminar = () => finalizar(puente()?.terminar() ?? null)

  if (est.fase === 'cuenta_regresiva') {
    return (
      <div className="pagina en-curso en-curso--cuenta">
        <p className="en-curso__preparate" aria-live="assertive">Preparate</p>
        <span className="numero en-curso__cuenta">{est.cuenta ?? ''}</span>
        <button type="button" className="boton boton--secundario boton--grande" onClick={terminar}>Cancelar</button>
      </div>
    )
  }

  const avance = est.progreso_objetivo === null ? null : Math.round(Math.min(1, Math.max(0, est.progreso_objetivo)) * 100)

  return (
    <div className="pagina en-curso">
      {guardando && (
        <div className="aviso aviso--suave" role="status">
          <p className="correr__texto">Guardando la carrera… Si tarda, podés volver a Correr: la carrera queda guardada en el celular y aparece la próxima vez que abras la app.</p>
          <Link to="/correr" replace className="boton boton--secundario">Volver a Correr</Link>
        </div>
      )}
      {est.gps === 'buscando' && <p className="aviso aviso--suave" role="status">Buscando señal de GPS…</p>}
      {est.fase === 'pausada' && <p className="en-curso__pausa" role="status">En pausa</p>}

      <div className="en-curso__principal">
        <span className="en-curso__etiqueta">Tiempo</span>
        <span className="numero en-curso__tiempo">{reloj(est.segundos)}</span>
      </div>

      <div className="en-curso__datos">
        <div className="en-curso__dato"><span className="en-curso__etiqueta">Distancia</span><span className="numero">{distancia(est.distancia_m)}</span></div>
        <div className="en-curso__dato"><span className="en-curso__etiqueta">Ritmo actual</span><span className="numero">{ritmo(est.ritmo_actual_s_km)}</span></div>
        <div className="en-curso__dato"><span className="en-curso__etiqueta">Ritmo promedio</span><span className="numero">{ritmo(est.ritmo_promedio_s_km)}</span></div>
      </div>

      {avance !== null && (
        <div className="en-curso__objetivo">
          <span className="en-curso__etiqueta">Objetivo: {avance}%</span>
          <div className="barra" role="progressbar" aria-label="Avance hacia el objetivo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={avance}>
            <span className="barra__relleno" style={{ width: `${avance}%` }} />
          </div>
        </div>
      )}

      {est.intervalo && (
        <div className="tarjeta en-curso__intervalo">
          <p className="en-curso__etiqueta">Intervalo {est.intervalo.indice} de {est.intervalo.total}</p>
          <div className="en-curso__intervalo-fila">
            <strong className="en-curso__tipo">{TIPO_INTERVALO[est.intervalo.tipo]}</strong>
            <span className="numero">{reloj(est.intervalo.restante_s)}</span>
          </div>
        </div>
      )}

      <div className="en-curso__botones">
        {est.fase === 'pausada'
          ? <button type="button" className="boton boton--principal boton--grande" disabled={guardando} onClick={() => accion('reanudar')}><Play size={22} aria-hidden /> Reanudar</button>
          : <button type="button" className="boton boton--secundario boton--grande" disabled={guardando} onClick={() => accion('pausar')}><Pause size={22} aria-hidden /> Pausa</button>}
        <button type="button" className="boton boton--peligro boton--grande" disabled={guardando} onClick={() => setConfirmando(true)}><Square size={22} aria-hidden /> Terminar</button>
      </div>

      {confirmando && (
        <ConfirmarDialogo
          titulo="¿Terminar la carrera?"
          mensaje="Se guarda lo que hiciste hasta ahora."
          confirmar="Terminar"
          onCancelar={() => setConfirmando(false)}
          onConfirmar={terminar}
        />
      )}
    </div>
  )
}
