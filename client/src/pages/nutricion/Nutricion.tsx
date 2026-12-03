import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Droplets, X } from 'lucide-react'
import { lunesDe, sumarDias, useBorrarRegistro, useNutriPerfil, usePlan, useRegistrar, useRegistro } from '../../api/nutricion'
import type { ComidaPlan, MomentoComida, ObjetivosNutri, PlanNutri, Registro, RegistroDia } from '../../api/tipos'
import { usePersonaActiva } from '../../app/PersonaContext'
import { AnilloDia } from '../../components/nutricion/AnilloDia'
import { BarrasMacros } from '../../components/nutricion/BarrasMacros'
import { DialogoCambio } from '../../components/nutricion/DialogoCambio'
import { FotoAlimento } from '../../components/nutricion/FotoAlimento'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga, hoyLocal } from '../../lib/formato'
import { AvisoFijo, BannerDesactualizado, ChipsComida, Faltan, TextoBloqueo, esBloqueo, faltanDe, sinAviso } from './comun'
import { guardarModoDetallado, modoDetallado } from './detallado'
import { MOMENTOS } from './pasos/comun'

export const nombreMomento = (m: ComidaPlan['momento']) => MOMENTOS.find(o => o.valor === m)?.texto ?? m

const DIAS_ATRAS = 7
const FORMATO_FECHA = /^\d{4}-\d\d-\d\d$/
/** La fecha si es real y cae entre hoy menos 7 días y hoy; si no, null. */
export function fechaReciente(f: string | null, hoy: string): string | null {
  if (!f || !FORMATO_FECHA.test(f) || sumarDias(f, 0) !== f) return null
  return f >= sumarDias(hoy, -DIAS_ATRAS) && f <= hoy ? f : null
}
const enlaceRegistrar = (fecha: string, momento?: MomentoComida) => `/nutricion/registrar?${momento ? `momento=${momento}&` : ''}fecha=${fecha}`
const semanaDe = (fecha: string) => { const [a, m, d] = fecha.split('-').map(Number); return lunesDe(new Date(a, m - 1, d)) }
const esDeComida = (r: Registro) => r.origen === 'plan' || r.origen === 'cambio'

function FilaRegistro({ r, onQuitar, ocupado }: { r: Registro; onQuitar: (uid: string) => void; ocupado: boolean }) {
  return (
    <li className="nutri-extra">
      <span className="nutri-extra__nombre">{r.nombre}</span>
      <span className="nutri-extra__kcal">{Math.round(r.kcal)} kcal</span>
      <button type="button" className="icono-boton" aria-label={`Quitar ${r.nombre}`} disabled={ocupado} onClick={() => onQuitar(r.uid)}><X size={16} aria-hidden /></button>
    </li>
  )
}

interface TarjetaProps {
  c: ComidaPlan
  semana: string
  fecha: string
  registrada?: Registro
  onTildar: (marcar: boolean) => void
  onCambiar: (boton: HTMLElement) => void
  extras: Registro[]
  onQuitar: (uid: string) => void
  ocupado: boolean
}

function TarjetaComida({ c, semana, fecha, registrada, onTildar, onCambiar, extras, onQuitar, ocupado }: TarjetaProps) {
  const principales = c.items.filter(i => !i.complemento)
  const cambiada = registrada?.origen === 'cambio'
  return (
    <div className="tarjeta nutri-comida-registro">
      <Link to={`/nutricion/comida/${semana}/${fecha}/${c.momento}`} className="nutri-comida">
        <FotoAlimento id={c.foto} />
        <span className="nutri-comida__texto">
          <span className="nutri-comida__momento">{nombreMomento(c.momento)}</span>
          <strong className="nutri-comida__nombre">{c.nombre}</strong>
          <ChipsComida c={c} />
          <span className="nutri-comida__items">
            {principales.slice(0, 3).map(i => <span key={i.alimento_id} className="nutri-comida__item"><span>{i.porcion_texto}</span> {i.nombre}</span>)}
          </span>
        </span>
        <span className="nutri-comida__kcal">{Math.round(c.kcal)} kcal</span>
      </Link>
      {registrada && (cambiada || registrada.version_anterior) && (
        <p className="nutri-registrada">
          <strong>{registrada.nombre}</strong>
          {cambiada && <span> en lugar de {c.receta_id === registrada.reemplaza ? c.nombre : 'la comida del plan'}</span>}
          {registrada.version_anterior && <span className="nutri-version">(versión anterior del plan)</span>}
        </p>
      )}
      {extras.length > 0 && <ul className="nutri-extras">{extras.map(e => <FilaRegistro key={e.uid} r={e} onQuitar={onQuitar} ocupado={ocupado} />)}</ul>}
      <div className="nutri-comida-acciones">
        <label className="nutri-fila nutri-fila--chica">
          <input type="checkbox" checked={!!registrada} disabled={ocupado} onChange={ev => onTildar(ev.target.checked)} aria-label="Comí esto" />
          <span aria-hidden>Comí esto</span>
        </label>
        <button type="button" className="boton boton--secundario" onClick={ev => onCambiar(ev.currentTarget)}>Cambiar</button>
        <Link to={enlaceRegistrar(fecha, c.momento)} className="boton boton--secundario">+ Extra</Link>
      </div>
    </div>
  )
}

interface DiaProps {
  fecha: string
  /** Fecha local de hoy (la sigue la página, así cambia a medianoche). */
  hoy: string
  onFecha: (f: string) => void
  registro: RegistroDia
  /** Comidas del plan de ese día; null si no hay plan o la persona no ve plan. */
  comidas: ComidaPlan[] | null
  /** Metas si el registro no las trae (el plan de hoy). */
  objetivosPlan?: ObjetivosNutri
  encabezado?: React.ReactNode
  pie?: React.ReactNode
  aviso?: string | null
}

function DiaRegistro({ fecha, hoy, onFecha, registro, comidas, objetivosPlan, encabezado, pie, aviso }: DiaProps) {
  const semana = semanaDe(fecha)
  const objetivos = registro.objetivos ?? objetivosPlan ?? null
  const registrar = useRegistrar()
  const borrar = useBorrarRegistro()
  const [cambiando, setCambiando] = useState<MomentoComida | null>(null)
  const botonCambiar = useRef<HTMLElement | null>(null)
  const ocupado = registrar.isPending || borrar.isPending
  // Con el diálogo abierto, el error de registrar se muestra solo adentro del diálogo.
  const error = (cambiando ? null : registrar.error) ?? borrar.error

  const items = registro.items
  const agua = items.filter(i => i.origen === 'agua')
  const ml = registro.totales.ml
  const momentosPlan = new Set((comidas ?? []).map(c => c.momento))
  const deComida = (m: MomentoComida) => items.find(i => esDeComida(i) && i.momento === m)
  const extrasDe = (m: MomentoComida) => items.filter(i => !esDeComida(i) && i.origen !== 'agua' && i.momento === m)
  const otros = items.filter(i => i.origen !== 'agua' && !(i.momento && momentosPlan.has(i.momento)))

  const tildar = (c: ComidaPlan, marcar: boolean) => {
    if (marcar) registrar.mutate({ fecha, origen: 'plan', semana, momento: c.momento })
    else { const r = deComida(c.momento); if (r) borrar.mutate(r.uid) }
  }
  const aguaMas = () => registrar.mutate({ fecha, origen: 'agua', ml: 250 })
  // La de mayor `actualizado` (si empatan o falta, la última de la lista).
  const aguaDeshacer = () => {
    const ultima = agua.reduce<Registro | undefined>((a, i) => (!a || (i.actualizado ?? '') >= (a.actualizado ?? '') ? i : a), undefined)
    if (ultima) borrar.mutate(ultima.uid)
  }
  // Estable: el diálogo enfoca "Cancelar" al abrir y no tiene que volver a hacerlo en cada render.
  const cerrarCambio = useCallback(() => { setCambiando(null); setTimeout(() => botonCambiar.current?.focus(), 0) }, [])
  const abrirCambio = (c: ComidaPlan, boton: HTMLElement) => { registrar.reset(); botonCambiar.current = boton; setCambiando(c.momento) }

  return (
    <>
      {encabezado}
      <section className="tarjeta bloque">
        <div className="nutri-dia-nav">
          <button type="button" className="icono-boton" aria-label="Día anterior" disabled={fecha <= sumarDias(hoy, -DIAS_ATRAS)} onClick={() => onFecha(sumarDias(fecha, -1))}><ChevronLeft size={20} aria-hidden /></button>
          <h2 className="bloque__titulo">{fecha === hoy ? 'Hoy' : fechaLarga(fecha)}</h2>
          <button type="button" className="icono-boton" aria-label="Día siguiente" disabled={fecha >= hoy} onClick={() => onFecha(sumarDias(fecha, 1))}><ChevronRight size={20} aria-hidden /></button>
        </div>
        {objetivos ? (
          <>
            <AnilloDia kcal={registro.totales.kcal} meta={objetivos.kcal} esHoy={fecha === hoy} />
            <BarrasMacros total={registro.totales} objetivos={objetivos} />
          </>
        ) : items.some(i => i.origen !== 'agua') && <p className="nutri-meta">{`Registraste ${Math.round(registro.totales.kcal)} kcal`}</p>}
        <div className="nutri-agua">
          <Droplets size={18} aria-hidden />
          <span>{objetivos ? `Agua: ${ml} de ${objetivos.agua_ml} ml` : `Agua: ${ml} ml`}</span>
          <button type="button" className="boton boton--secundario" disabled={ocupado} onClick={aguaMas}>+ 250 ml</button>
          <button type="button" className="boton boton--secundario" disabled={ocupado || agua.length === 0} onClick={aguaDeshacer}>Deshacer</button>
        </div>
        {aviso && <p className="bloque__ayuda">{aviso}</p>}
        <div className="acciones">
          <Link to={enlaceRegistrar(fecha)} className="boton boton--secundario">Registrar comida</Link>
        </div>
      </section>
      {error && <p className="aviso aviso--error" role="alert">{error.message}</p>}
      {comidas && comidas.length > 0 ? (
        <div className="nutri-comidas">
          {comidas.map(c => (
            <TarjetaComida
              key={c.momento} c={c} semana={semana} fecha={fecha} registrada={deComida(c.momento)} extras={extrasDe(c.momento)}
              onTildar={m => tildar(c, m)} onCambiar={b => abrirCambio(c, b)} onQuitar={uid => borrar.mutate(uid)} ocupado={ocupado}
            />
          ))}
        </div>
      ) : (comidas !== null || objetivos) && <p className="aviso">Sin comidas armadas para este día.</p>}
      {otros.length > 0 && (
        <section className="tarjeta bloque">
          <h2 className="bloque__titulo">Otros registros del día</h2>
          <ul className="nutri-extras">{otros.map(o => <FilaRegistro key={o.uid} r={o} onQuitar={uid => borrar.mutate(uid)} ocupado={ocupado} />)}</ul>
        </section>
      )}
      {pie}
      {cambiando && <DialogoCambio semana={semana} fecha={fecha} momento={cambiando} nombreMomento={nombreMomento(cambiando)} registrar={registrar} onCerrar={cerrarCambio} />}
    </>
  )
}

/** Registro de un día sin plan ni metas (persona bloqueada o con datos incompletos): solo lo que registró. */
function SoloRegistro({ fecha, hoy, onFecha }: { fecha: string; hoy: string; onFecha: (f: string) => void }) {
  const registro = useRegistro(fecha)
  if (registro.isPending) return <p className="aviso">Cargando…</p>
  if (registro.isError) return <p className="aviso aviso--error" role="alert">{registro.error.message}</p>
  return <DiaRegistro fecha={fecha} hoy={hoy} onFecha={onFecha} registro={registro.data} comidas={null} />
}

interface HoyProps { plan: PlanNutri; semana: string; desactualizado: boolean; fecha: string; hoy: string; onFecha: (f: string) => void }

function Hoy({ plan, semana, desactualizado, fecha, hoy, onFecha }: HoyProps) {
  const registro = useRegistro(fecha)
  const esHoy = fecha === hoy
  const dia = esHoy ? plan.dias.find(d => d.fecha === hoy) ?? plan.dias[0] : undefined
  if (registro.isPending) return <p className="aviso">Cargando…</p>
  if (registro.isError) return <p className="aviso aviso--error" role="alert">{registro.error.message}</p>
  if (esHoy && !dia) return <p className="aviso">Todavía no hay comidas armadas para esta semana.</p>
  return (
    <DiaRegistro
      fecha={fecha} hoy={hoy} onFecha={onFecha} registro={registro.data} comidas={esHoy ? dia!.comidas : registro.data.plan_del_dia} objetivosPlan={esHoy ? plan.objetivos : undefined}
      encabezado={esHoy && desactualizado ? <BannerDesactualizado semana={semana} /> : null}
      aviso={esHoy && dia?.aproximado ? 'Hoy no llegamos a tu meta con los alimentos que marcaste: sumá más alimentos en Editar mis respuestas.' : null}
      pie={
        <div className="acciones">
          <Link to="/nutricion/semana" className="boton">Ver la semana</Link>
          <Link to="/nutricion/compras" className="boton boton--secundario">Lista de compras</Link>
          <Link to="/nutricion/cuestionario" className="boton boton--secundario">Editar mis respuestas</Link>
        </div>
      }
    />
  )
}

/** Interruptor "Modo detallado" (registrar en gramos) y accesos que valen en cualquier estado: Mis alimentos e Historial. */
function Preferencias() {
  const { persona } = usePersonaActiva()
  const [detallado, setDetallado] = useState(() => modoDetallado(persona.id))
  return (
    <div className="nutri-preferencias">
      <label className="nutri-fila nutri-fila--chica">
        <input type="checkbox" checked={detallado} onChange={ev => { setDetallado(ev.target.checked); guardarModoDetallado(persona.id, ev.target.checked) }} />
        <span>Modo detallado</span>
      </label>
      <Link to="/nutricion/mis-alimentos" className="boton boton--secundario">Mis alimentos</Link>
      <Link to="/nutricion/historial" className="boton boton--secundario">Historial</Link>
    </div>
  )
}

/**
 * Día que muestra la página. Mientras la persona no eligió otro día, sigue a "hoy": si pasa la medianoche
 * con la app abierta, al volver (foco, pestaña visible) o en el chequeo de cada minuto pasa al día nuevo.
 * Si eligió otro día (o llegó con ?fecha=), lo conserva.
 */
function useDiaElegido() {
  const [params] = useSearchParams()
  const [hoy, setHoy] = useState(hoyLocal)
  const [elegida, setElegida] = useState<string | null>(() => { const f = fechaReciente(params.get('fecha'), hoyLocal()); return f === hoyLocal() ? null : f })
  useEffect(() => {
    const revisar = () => setHoy(hoyLocal())
    document.addEventListener('visibilitychange', revisar)
    window.addEventListener('focus', revisar)
    const reloj = setInterval(revisar, 60_000)
    return () => { document.removeEventListener('visibilitychange', revisar); window.removeEventListener('focus', revisar); clearInterval(reloj) }
  }, [])
  // Volver a hoy con las flechas es volver a seguir a hoy.
  const elegir = (f: string) => setElegida(f === hoy ? null : f)
  return { hoy, fecha: elegida ?? hoy, elegir }
}

export function Nutricion() {
  const perfil = useNutriPerfil()
  const { hoy, fecha, elegir: setFecha } = useDiaElegido()
  const semana = semanaDe(hoy)
  const p = perfil.data
  const listo = !!p && !p.bloqueado && !sinAviso(p) && p.faltan.length === 0
  const plan = usePlan(semana, listo)
  // Sin plan o bloqueada, la persona igual registra lo que come (sin metas).
  const registroLibre = <SoloRegistro fecha={fecha} hoy={hoy} onFecha={setFecha} />

  let cuerpo
  if (perfil.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (perfil.isError) cuerpo = <p className="aviso aviso--error" role="alert">{perfil.error.message}</p>
  else if (p!.bloqueado) cuerpo = <><TextoBloqueo />{registroLibre}</>
  else if (sinAviso(p!)) {
    cuerpo = (
      <>
        <section className="tarjeta bloque">
          <h2 className="bloque__titulo">Armá tu plan de comidas</h2>
          <p className="bloque__ayuda">Respondé unas preguntas y armamos una semana de comidas a tu medida, con porciones caseras.</p>
          <Link to="/nutricion/cuestionario" className="boton">Empezar</Link>
        </section>
        {registroLibre}
      </>
    )
  } else if (p!.faltan.length > 0) cuerpo = <><Faltan faltan={p!.faltan} />{registroLibre}</>
  else if (plan.isPending) cuerpo = <p className="aviso">Armando tu plan…</p>
  else if (plan.isError) {
    const faltan = faltanDe(plan.error)
    cuerpo = <>{esBloqueo(plan.error) ? <TextoBloqueo /> : faltan ? <Faltan faltan={faltan} /> : <p className="aviso aviso--error" role="alert">{plan.error.message}</p>}{registroLibre}</>
  } else cuerpo = <Hoy plan={plan.data} semana={semana} desactualizado={p!.desactualizado} fecha={fecha} hoy={hoy} onFecha={setFecha} />

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Nutrición" />
      {cuerpo}
      <Preferencias />
      <AvisoFijo />
    </div>
  )
}
