import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { History } from 'lucide-react'
import { useCarreras, useImportarCarreras, useIniciarCarrera, usePlanes, useResumenCarreras, type PedidoCarrera } from '../api/carreras'
import type { ModoCarrera, ObjetivoCarrera, PlanCarrera } from '../api/tipos'
import { CabeceraPagina } from '../components/ui/CabeceraPagina'
import { usePersonaActiva } from '../app/PersonaContext'
import { guardarPersonaCarrera } from '../lib/carreraPersona'
import { EVENTO_NATIVO, puente, usePuente, type Puente } from '../lib/nativo'
import { distancia } from '../lib/ritmo'
import { FilaCarrera } from './correr/HistorialCarreras'

const MODOS: { id: ModoCarrera; texto: string }[] = [
  { id: 'libre', texto: 'Libre' },
  { id: 'objetivo', texto: 'Objetivo' },
  { id: 'plan', texto: 'Plan' },
]
const DISTANCIAS = [{ texto: '3 km', valor: 3000 }, { texto: '5 km', valor: 5000 }, { texto: '10 km', valor: 10000 }, { texto: '21,1 km', valor: 21100 }]
const TIEMPOS = [{ texto: '20 min', valor: 1200 }, { texto: '30 min', valor: 1800 }, { texto: '45 min', valor: 2700 }, { texto: '60 min', valor: 3600 }]

type Aviso = 'gps' | 'ubicacion' | 'error'
const MENSAJES_VUELTA: Record<string, string> = {
  descartada: 'La carrera fue muy corta o no hubo señal de GPS, así que no se guardó.',
  no_guardada: 'No pudimos guardar la carrera ahora. Quedó guardada en el celular; aparece la próxima vez que abras la app.',
}

function diaQueSigue(plan: PlanCarrera) {
  return plan.siguiente === null ? null : plan.dias.find(d => d.numero === plan.siguiente) ?? null
}

function Chips<T extends string | number>({ nombre, opciones, valor, onElegir }: {
  nombre: string
  opciones: { id: T; texto: string }[]
  valor: T
  onElegir: (id: T) => void
}) {
  return (
    <div className="chips" role="group" aria-label={nombre}>
      {opciones.map(o => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} className={`chip${o.id === valor ? ' chip--activo' : ''}`} onClick={() => onElegir(o.id)}>{o.texto}</button>
      ))}
    </div>
  )
}

export function Correr() {
  const navigate = useNavigate()
  const ubicacion = useLocation()
  const pu = usePuente()
  const { persona } = usePersonaActiva()
  const resumen = useResumenCarreras()
  const ultimas = useCarreras(3)
  const planes = usePlanes()
  const iniciar = useIniciarCarrera()
  const importar = useImportarCarreras()

  const [modo, setModo] = useState<ModoCarrera>('libre')
  const [tipoObjetivo, setTipoObjetivo] = useState<ObjetivoCarrera['tipo']>('distancia')
  const [valorObjetivo, setValorObjetivo] = useState<Record<ObjetivoCarrera['tipo'], number>>({ distancia: 5000, tiempo: 1800 })
  const [planId, setPlanId] = useState<string | null>(null)
  const [diaElegido, setDiaElegido] = useState<number | null>(null)
  const [explicando, setExplicando] = useState(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [vuelta, setVuelta] = useState<string | null>(() => {
    const e = ubicacion.state as { aviso?: string; nombre?: string } | null
    if (e?.aviso === 'otra_persona') return e.nombre ? `La carrera quedó guardada en ${e.nombre}.` : 'La carrera quedó guardada en otra persona.'
    return e?.aviso ? MENSAJES_VUELTA[e.aviso] ?? null : null
  })
  const esperandoPermiso = useRef(false)
  const importado = useRef(false)

  // Al abrir: si hay una carrera en marcha se vuelve a ella; si no, se trae lo que terminó desde la notificación (una sola vez).
  useEffect(() => {
    if (!pu) return
    const fase = pu.estado().fase
    if (fase === 'cuenta_regresiva' || fase === 'corriendo' || fase === 'pausada') {
      navigate('/correr/en-curso', { replace: true })
      return
    }
    if (!importado.current) {
      importado.current = true
      importar.mutate()
    }
    // importar.mutate es estable; el guardián `importado` evita repetir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pu])

  const lista = planes.data ?? []
  const plan = lista.find(p => p.id === planId) ?? lista[0] ?? null
  const dia = diaElegido ?? plan?.siguiente ?? 0

  const pedido = (): PedidoCarrera | null => {
    if (modo === 'libre') return { modo }
    if (modo === 'objetivo') return { modo, objetivo: { tipo: tipoObjetivo, valor: valorObjetivo[tipoObjetivo] } }
    return plan ? { modo, plan_id: plan.id, plan_dia: dia } : null
  }

  const lanzar = (p: Puente) => {
    const ped = pedido()
    if (!ped) return
    iniciar.mutate(ped, {
      onSuccess: cfg => {
        guardarPersonaCarrera(persona.id)
        const r = p.iniciar(cfg)
        if (r === 'ok' || r === 'ya_hay_una') navigate('/correr/en-curso')
        else if (r === 'sin_gps') setAviso('gps')
        else if (r === 'sin_permiso') setAviso('ubicacion')
        else setAviso('error')
      },
      onError: () => setAviso('error'),
    })
  }

  /** Antes de empezar: GPS prendido, permiso concedido y recién ahí se le pide la carrera al servidor. */
  const arrancar = (p: Puente) => {
    setAviso(null)
    setVuelta(null)
    const d = p.disponible()
    if (!d.gps) setAviso('gps')
    else if (d.permiso === 'pendiente') setExplicando(true)
    else if (d.permiso !== 'concedido') setAviso('ubicacion')
    else lanzar(p)
  }
  const arrancarRef = useRef(arrancar)
  arrancarRef.current = arrancar

  // Vuelve el diálogo de permisos de Android: se vuelve a evaluar solo si lo estábamos esperando.
  useEffect(() => {
    const alVolver = (ev: Event) => {
      if ((ev as CustomEvent).detail !== 'permisos' || !esperandoPermiso.current) return
      esperandoPermiso.current = false
      const p = puente()
      if (p) arrancarRef.current(p)
    }
    window.addEventListener(EVENTO_NATIVO, alVolver)
    return () => window.removeEventListener(EVENTO_NATIVO, alVolver)
  }, [])

  const continuar = () => {
    setExplicando(false)
    esperandoPermiso.current = true
    pu?.pedirPermisos()
  }

  const semana = resumen.data?.esta_semana

  return (
    <div className="pagina correr">
      <CabeceraPagina titulo="Correr" accion={<Link to="/correr/historial" className="boton boton--secundario"><History size={20} aria-hidden /> Ver historial</Link>} />

      {vuelta && (
        <div className="aviso aviso--suave" role="status">
          <p className="correr__texto">{vuelta}</p>
          <button type="button" className="boton boton--texto" onClick={() => setVuelta(null)}>Entendido</button>
        </div>
      )}

      {pu ? (
        <section className="tarjeta correr__armar" aria-label="Nueva carrera">
          <Chips nombre="Tipo de carrera" opciones={MODOS} valor={modo} onElegir={setModo} />

          {modo === 'libre' && <p className="bloque__ayuda">Corré a tu ritmo: medimos tiempo, distancia y ritmo.</p>}

          {modo === 'objetivo' && (
            <div className="correr__objetivo">
              <Chips nombre="Tipo de objetivo" opciones={[{ id: 'distancia', texto: 'Distancia' }, { id: 'tiempo', texto: 'Tiempo' }]} valor={tipoObjetivo} onElegir={setTipoObjetivo} />
              <Chips
                nombre="Meta"
                opciones={(tipoObjetivo === 'distancia' ? DISTANCIAS : TIEMPOS).map(o => ({ id: o.valor, texto: o.texto }))}
                valor={valorObjetivo[tipoObjetivo]}
                onElegir={v => setValorObjetivo(x => ({ ...x, [tipoObjetivo]: v }))}
              />
            </div>
          )}

          {modo === 'plan' && (
            <div className="correr__planes">
              {planes.isError && <p className="aviso aviso--error" role="alert">No pudimos cargar los planes.</p>}
              {lista.map(p => {
                const sigue = diaQueSigue(p)
                const activo = plan?.id === p.id
                return (
                  <button key={p.id} type="button" aria-pressed={activo} className={`plan${activo ? ' plan--activo' : ''}`} onClick={() => { setPlanId(p.id); setDiaElegido(null) }}>
                    <strong className="plan__nombre">{p.nombre}</strong>
                    <span className="plan__desc">{p.descripcion}</span>
                    <span className="plan__sigue">{sigue ? `Sigue: Semana ${sigue.semana}, día ${sigue.dia}` : 'Plan completo'}</span>
                  </button>
                )
              })}
              {plan && (
                <label className="campo">
                  <span className="campo__etiqueta">Día del plan</span>
                  <select className="control" value={dia} onChange={ev => setDiaElegido(Number(ev.target.value))}>
                    {plan.dias.map(d => (
                      <option key={d.numero} value={d.numero}>
                        Semana {d.semana}, día {d.dia} · {d.titulo}{plan.completados.includes(d.numero) ? ' (hecho)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {aviso === 'gps' && (
            <div className="aviso aviso--suave" role="alert">
              <p className="correr__texto">Activá la ubicación del celular para registrar la carrera.</p>
              <button type="button" className="boton boton--secundario" onClick={() => pu.abrirAjustesUbicacion()}>Activar ubicación</button>
            </div>
          )}
          {aviso === 'ubicacion' && (
            <div className="aviso aviso--suave" role="alert">
              <p className="correr__texto">Rumbo Fit necesita la ubicación precisa para medir la distancia. Activala en los ajustes de la app.</p>
              <button type="button" className="boton boton--secundario" onClick={() => pu.abrirAjustes()}>Abrir ajustes</button>
            </div>
          )}
          {aviso === 'error' && <p className="aviso aviso--error" role="alert">No pudimos empezar la carrera. Probá de nuevo.</p>}

          <button type="button" className="boton boton--principal boton--grande boton--ancho" disabled={iniciar.isPending || (modo === 'plan' && !plan)} onClick={() => arrancar(pu)}>Empezar</button>
        </section>
      ) : (
        <p className="aviso">Para registrar una carrera usá la app de Rumbo Fit en el celular.</p>
      )}

      <section className="tarjeta correr__semana" aria-label="Esta semana">
        <span className="correr__etiqueta">Esta semana</span>
        <span className="numero correr__km">{semana ? distancia(semana.distancia_m) : '–'}</span>
        {semana && <span className="correr__etiqueta">{semana.carreras === 1 ? '1 carrera' : `${semana.carreras} carreras`}</span>}
      </section>

      <section aria-labelledby="ultimas-carreras">
        <h2 id="ultimas-carreras">Últimas carreras</h2>
        {ultimas.isPending && <p className="aviso">Cargando…</p>}
        {ultimas.isError && <p className="aviso aviso--error" role="alert">No pudimos cargar tus carreras.</p>}
        {ultimas.isSuccess && ultimas.data.items.length === 0 && <p className="aviso">Todavía no corriste. Tu primera carrera aparece acá.</p>}
        <ul className="historial">
          {ultimas.data?.items.map(c => <li key={c.id}><FilaCarrera c={c} /></li>)}
        </ul>
      </section>

      {explicando && (
        <div className="modal modal--centro" onClick={ev => { if (ev.target === ev.currentTarget) setExplicando(false) }}>
          <div className="modal__caja" role="dialog" aria-modal="true" aria-labelledby="permiso-titulo">
            <h2 id="permiso-titulo" className="modal__titulo">Antes de empezar</h2>
            <p className="bloque__ayuda">Para medir tu carrera, Rumbo Fit usa el GPS del celular mientras corrés, también con la pantalla apagada. El recorrido queda guardado en tu equipo.</p>
            <div className="acciones acciones--fin">
              <button type="button" className="boton boton--secundario" onClick={() => setExplicando(false)}>Cancelar</button>
              <button type="button" className="boton boton--principal" onClick={continuar}>Continuar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
