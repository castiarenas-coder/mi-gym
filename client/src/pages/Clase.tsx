import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { enviar } from '../api/cliente'
import { useClases } from '../api/clases'
import { ConfirmarDialogo } from '../components/ConfirmarDialogo'
import { mantenerPantalla } from '../lib/pantalla'
import { cargarApiYoutube, crearReproductor, type Reproductor } from '../lib/youtube'

// Estados de YouTube.PlayerState: 0 terminó, 1 reproduciendo.
const ESTADO_FIN = 0
const ESTADO_REPRODUCIENDO = 1
const ERRORES_REPRODUCTOR = [2, 5, 100, 101, 150, 153]
const MINIMO_SEGUNDOS = 60
const MAX_SEGUNDOS = 21600

type Fase = 'viendo' | 'confirmando' | 'error' | 'hiciste' | 'minutos' | 'terminada'

/** El servidor acepta de 1 a 21600 segundos enteros: nunca se manda 0. */
const segundosValidos = (s: number) => Math.min(MAX_SEGUNDOS, Math.max(1, Math.round(s)))

const duracion = (s: number) => {
  const m = Math.floor(s / 60)
  const r = s % 60
  return m > 0 ? `${m} min${r ? ` ${r} s` : ''}` : `${r} s`
}

/** Reproductor de una clase de YouTube: cuenta lo realmente reproducido y lo guarda como sesión en el historial. */
export function Clase() {
  const { origen, id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const qc = useQueryClient()
  const { data, isLoading } = useClases()
  const clase = data?.categorias.flatMap(c => c.clases).find(c => c.origen === origen && c.id === id)

  const [fase, setFase] = useState<Fase>('viendo')
  const [sinInternet, setSinInternet] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  const [segundosVistos, setSegundosVistos] = useState(0)
  const [guardado, setGuardado] = useState<number | null>(null)
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null)
  const [minutos, setMinutos] = useState('')
  const [minutosMal, setMinutosMal] = useState(false)

  const contenedor = useRef<HTMLDivElement>(null)
  const reproductor = useRef<Reproductor | null>(null)
  const segundos = useRef(0)
  const reloj = useRef<ReturnType<typeof setInterval> | null>(null)
  const guardando = useRef(false)

  const guardar = useMutation({
    mutationFn: (v: { segundos: number }) =>
      enviar('POST', '/clases/terminar', { origen: clase!.origen, id: clase!.id, titulo: clase!.titulo.slice(0, 100), segundos: segundosValidos(v.segundos) }),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['sesiones'] }),
      qc.invalidateQueries({ queryKey: ['progreso'] }),
      qc.invalidateQueries({ queryKey: ['ejercicio'] }),
    ]),
  })

  const parar = useCallback(() => {
    if (reloj.current) clearInterval(reloj.current)
    reloj.current = null
    void mantenerPantalla(false)
  }, [])

  const terminar = useCallback(async (s: number) => {
    if (guardando.current) return
    guardando.current = true
    setErrorGuardar(null)
    parar()
    try {
      await guardar.mutateAsync({ segundos: s })
      reproductor.current?.destruir()
      reproductor.current = null
      setGuardado(segundosValidos(s))
      setFase('terminada')
    } catch {
      guardando.current = false
      setErrorGuardar('No se pudo guardar. Probá de nuevo.')
      setFase(f => (f === 'confirmando' ? 'viendo' : f))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parar])

  const alEstado = useCallback((estado: number) => {
    if (guardando.current) return
    if (estado === ESTADO_REPRODUCIENDO) {
      void mantenerPantalla(true)
      if (!reloj.current) {
        reloj.current = setInterval(() => {
          segundos.current += 1
          setSegundosVistos(segundos.current)
        }, 1000)
      }
      return
    }
    if (reloj.current) { clearInterval(reloj.current); reloj.current = null }
    void mantenerPantalla(false)
    if (estado === ESTADO_FIN) {
      // Un video de menos de un minuto no se guarda solo: se pregunta igual que con el botón.
      if (segundos.current >= MINIMO_SEGUNDOS) void terminar(segundos.current)
      else setFase('confirmando')
    }
  }, [terminar])

  const alError = useCallback((codigo: number) => {
    if (!ERRORES_REPRODUCTOR.includes(codigo) || guardando.current) return
    parar()
    reproductor.current?.destruir()
    reproductor.current = null
    setFase('error')
  }, [parar])

  const youtubeId = clase?.youtube_id
  useEffect(() => {
    if (!youtubeId || sinInternet) return
    let vigente = true
    cargarApiYoutube().then(() => {
      const el = contenedor.current
      if (!vigente || !el) return
      const destino = document.createElement('div')
      el.appendChild(destino)
      reproductor.current = crearReproductor(destino, youtubeId, { onEstado: alEstado, onError: alError })
    }).catch(() => { if (vigente) setSinInternet(true) })
    return () => {
      vigente = false
      reproductor.current?.destruir()
      reproductor.current = null
      parar()
    }
  }, [youtubeId, sinInternet, alEstado, alError, parar])

  const volver = () => { if (location.key === 'default') navigate('/entrenar'); else navigate(-1) }

  if (isLoading) return <p className="bloque__ayuda" role="status">Cargando…</p>
  if (!clase) {
    return (
      <section className="pagina clase-pagina">
        <p className="aviso">No encontramos esa clase</p>
        <button type="button" className="boton boton--secundario" onClick={volver}>Volver</button>
      </section>
    )
  }

  const enlaceYoutube = `https://www.youtube.com/watch?v=${clase.youtube_id}`

  const guardarMinutos = () => {
    const n = Number(minutos)
    if (minutos.trim() === '' || !Number.isFinite(n) || n < 1 || n > 240) { setMinutosMal(true); return }
    void terminar(Math.round(n) * 60)
  }

  return (
    <section className="pagina clase-pagina">
      <header className="cabecera-pagina">
        <h1 className="cabecera-pagina__titulo">{clase.titulo}</h1>
        <div className="cabecera-pagina__accion">
          <button type="button" className="boton boton--secundario" onClick={volver}>Volver</button>
        </div>
      </header>

      {sinInternet && <p className="aviso aviso--error" role="alert">Necesitás internet para ver esta clase</p>}

      {!sinInternet && fase !== 'error' && fase !== 'hiciste' && fase !== 'minutos' && (
        <div className="clase__video" ref={contenedor} />
      )}

      {fase === 'error' && (
        <div className="clase__error">
          <p className="aviso aviso--error" role="alert">Este video no se puede ver dentro de la app</p>
          <a className="boton boton--principal" href={enlaceYoutube} target="_blank" rel="noopener noreferrer" onClick={() => setFase('hiciste')}>Abrir en YouTube</a>
        </div>
      )}

      {fase === 'hiciste' && (
        <div className="clase__error">
          <p className="bloque__titulo">¿La hiciste?</p>
          <div className="acciones">
            <button type="button" className="boton boton--principal" onClick={() => (clase.minutos ? void terminar(clase.minutos * 60) : setFase('minutos'))}>Sí</button>
            <button type="button" className="boton boton--secundario" onClick={volver}>No</button>
          </div>
        </div>
      )}

      {fase === 'minutos' && (
        <form className="clase__error" noValidate onSubmit={ev => { ev.preventDefault(); guardarMinutos() }}>
          <label className="campo">
            <span className="campo__etiqueta">¿Cuántos minutos hiciste?</span>
            <input className="control" inputMode="numeric" value={minutos} onChange={e => { setMinutos(e.target.value.replace(/\D/g, '')); setMinutosMal(false) }} />
          </label>
          {minutosMal && <p className="aviso aviso--error" role="alert">Los minutos deben ser entre 1 y 240</p>}
          <button type="submit" className="boton boton--principal" disabled={guardar.isPending}>Guardar</button>
        </form>
      )}

      {fase === 'terminada' && guardado !== null && (
        <div className="clase__fin">
          <p className="bloque__titulo">Terminaste</p>
          <p className="bloque__ayuda">{duracion(guardado)} guardados en tu historial.</p>
        </div>
      )}

      {errorGuardar && <p className="aviso aviso--error" role="alert">{errorGuardar}</p>}

      {(fase === 'viendo' || fase === 'confirmando') && !sinInternet && (
        <div className="acciones">
          <button type="button" className="boton boton--principal" disabled={guardar.isPending}
            onClick={() => (segundos.current >= MINIMO_SEGUNDOS ? void terminar(segundos.current) : setFase('confirmando'))}>
            Terminé la clase
          </button>
          <span className="bloque__ayuda" aria-live="off">{duracion(segundosVistos)}</span>
        </div>
      )}

      {fase === 'confirmando' && (
        <ConfirmarDialogo
          titulo="¿Guardar igual?"
          mensaje={`Solo viste ${duracion(segundosVistos)} de la clase.`}
          confirmar="Guardar"
          ocupado={guardar.isPending}
          onConfirmar={() => void terminar(segundos.current)}
          onCancelar={() => setFase('viendo')}
        />
      )}
    </section>
  )
}
