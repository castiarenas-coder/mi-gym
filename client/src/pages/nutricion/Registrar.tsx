import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueries } from '@tanstack/react-query'
import { api } from '../../api/cliente'
import { sumarDias, useCatalogoNutri, usePropios, useRegistrar } from '../../api/nutricion'
import type { AlimentoCatalogo, AlimentoPropio, MomentoComida, RegistroDia } from '../../api/tipos'
import { usePersonaActiva } from '../../app/PersonaContext'
import { FormPropio } from '../../components/nutricion/FormPropio'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga, hoyLocal } from '../../lib/formato'
import { modoDetallado } from './detallado'
import { fechaReciente } from './Nutricion'
import { MOMENTOS } from './pasos/comun'

const DIAS_RECIENTES = 7
const MAX_RESULTADOS = 40
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** ½, 1, 1½ … 10 */
const PORCIONES = Array.from({ length: 20 }, (_, i) => (i + 1) / 2)
const textoPorcion = (n: number) => (Number.isInteger(n) ? String(n) : n < 1 ? '½' : `${Math.floor(n)}½`)

type Elegido = { tipo: 'alimento'; a: AlimentoCatalogo } | { tipo: 'propio'; p: AlimentoPropio }
interface Resultado { clave: string; nombre: string; detalle: string; elegido: Elegido }

/** Hoy vuelve a /nutricion; otro día lo lleva en la URL para que Nutrición abra en ese día. */
const volverA = (fecha: string) => (fecha === hoyLocal() ? '/nutricion' : `/nutricion?fecha=${fecha}`)

const kcalPorcionCatalogo = (a: AlimentoCatalogo) => Math.round((a.por100.kcal * a.porcion.g) / 100)

/** Valores de lo elegido para una cantidad: mismas cuentas que el servidor (solo para mostrar el total). */
function totalDe(e: Elegido, cantidad: number, unidad: 'g' | 'porcion') {
  if (e.tipo === 'alimento') {
    const f = (unidad === 'g' ? cantidad : cantidad * e.a.porcion.g) / 100
    return { kcal: e.a.por100.kcal * f, prot: e.a.por100.prot * f, carb: e.a.por100.carb * f, grasa: e.a.por100.grasa * f }
  }
  const p = e.p
  const porciones = unidad === 'g' ? cantidad / (p.porcion_g ?? 1) : cantidad
  return { kcal: p.kcal * porciones, prot: p.prot * porciones, carb: p.carb * porciones, grasa: p.grasa * porciones }
}

interface CantidadProps { elegido: Elegido; momento?: MomentoComida; fecha: string; detallado: boolean; onCambiar: () => void }

function Cantidad({ elegido, momento: pedido, fecha, detallado, onCambiar }: CantidadProps) {
  const navigate = useNavigate()
  const [momento, setMomento] = useState<MomentoComida | ''>(pedido ?? '')
  const registrar = useRegistrar()
  const nombre = elegido.tipo === 'alimento' ? elegido.a.nombre : elegido.p.nombre
  const porcionTexto = elegido.tipo === 'alimento' ? elegido.a.porcion.texto : elegido.p.porcion_texto
  const permiteGramos = detallado && (elegido.tipo === 'alimento' || (elegido.p.porcion_g ?? 0) > 0)
  const [unidad, setUnidad] = useState<'g' | 'porcion'>('porcion')
  const [porciones, setPorciones] = useState(1)
  const [gramos, setGramos] = useState('100')
  const enGramos = permiteGramos && unidad === 'g'
  const g = Number(gramos.replace(',', '.'))
  const gramosValidos = Number.isFinite(g) && g >= 1 && g <= 3000
  const cantidad = enGramos ? g : porciones
  const total = enGramos && !gramosValidos ? null : totalDe(elegido, cantidad, enGramos ? 'g' : 'porcion')

  const guardar = () => {
    if (!total) return
    const comun = { fecha, cantidad, unidad: enGramos ? 'g' : 'porcion', ...(momento ? { momento } : {}) }
    const cuerpo = elegido.tipo === 'alimento'
      ? { ...comun, origen: 'alimento' as const, alimento_id: elegido.a.id }
      : { ...comun, origen: 'propio' as const, propio_uid: elegido.p.uid }
    registrar.mutate(cuerpo, { onSuccess: () => navigate(volverA(fecha)) })
  }

  return (
    <section className="tarjeta bloque nutri-form">
      <h2 className="bloque__titulo">{nombre}</h2>
      {porcionTexto && <p className="bloque__ayuda">1 porción: {porcionTexto}</p>}
      <label className="campo">
        <span className="campo__etiqueta">Momento</span>
        <select className="control" value={momento} onChange={ev => setMomento(ev.target.value as MomentoComida | '')}>
          <option value="">Sin momento</option>
          {MOMENTOS.map(m => <option key={m.valor} value={m.valor}>{m.texto}</option>)}
        </select>
      </label>
      {permiteGramos && (
        <label className="campo">
          <span className="campo__etiqueta">Unidad</span>
          <select className="control" value={unidad} onChange={ev => setUnidad(ev.target.value as 'g' | 'porcion')}>
            <option value="porcion">Porciones</option>
            <option value="g">Gramos</option>
          </select>
        </label>
      )}
      {enGramos ? (
        <label className="campo">
          <span className="campo__etiqueta">Cantidad</span>
          <input className="control" inputMode="decimal" value={gramos} onChange={ev => setGramos(ev.target.value)} aria-invalid={!gramosValidos} />
        </label>
      ) : (
        <label className="campo">
          <span className="campo__etiqueta">{permiteGramos ? 'Cantidad' : 'Porciones'}</span>
          <select className="control" value={porciones} onChange={ev => setPorciones(Number(ev.target.value))} aria-label={permiteGramos ? 'Cantidad' : 'Porciones'}>
            {PORCIONES.map(n => <option key={n} value={n}>{textoPorcion(n)}</option>)}
          </select>
        </label>
      )}
      {total ? (
        <p className="nutri-total"><strong>Total: {Math.round(total.kcal)} kcal</strong> · P {Math.round(total.prot)} g · C {Math.round(total.carb)} g · G {Math.round(total.grasa)} g</p>
      ) : <p className="aviso aviso--error" role="alert">Los gramos deben estar entre 1 y 3000</p>}
      {registrar.isError && <p className="aviso aviso--error" role="alert">{registrar.error.message}</p>}
      <div className="acciones">
        <button type="button" className="boton" disabled={!total || registrar.isPending} onClick={guardar}>Registrar</button>
        <button type="button" className="boton boton--secundario" disabled={registrar.isPending} onClick={onCambiar}>Elegir otro</button>
      </div>
    </section>
  )
}

export function Registrar() {
  const { persona } = usePersonaActiva()
  const [params] = useSearchParams()
  const pedido = params.get('momento')
  const momento = MOMENTOS.find(m => m.valor === pedido)?.valor
  // Día al que va el registro: el de la URL si está entre hoy menos 7 días y hoy; si no, hoy.
  const fecha = fechaReciente(params.get('fecha'), hoyLocal()) ?? hoyLocal()
  const detallado = modoDetallado(persona.id)
  const [busca, setBusca] = useState('')
  const [elegido, setElegido] = useState<Elegido | null>(null)
  const [creando, setCreando] = useState(false)
  const catalogo = useCatalogoNutri()
  const propios = usePropios()

  // Lo registrado en los últimos días: sus alimentos salen primero (después de los libres).
  const hoy = hoyLocal()
  const dias = useQueries({
    queries: Array.from({ length: DIAS_RECIENTES }, (_, i) => {
      const fecha = sumarDias(hoy, -i)
      return { queryKey: ['nutricion', 'registro', fecha], queryFn: () => api<RegistroDia>(`/nutricion/registro?fecha=${encodeURIComponent(fecha)}`) }
    }),
  })
  const recientes = useMemo(() => {
    const s = new Set<string>()
    for (const d of dias) for (const i of d.data?.items ?? []) { if (i.alimento_id) s.add(i.alimento_id); if (i.propio_uid) s.add(i.propio_uid) }
    return s
  }, [dias])

  const resultados = useMemo(() => {
    const q = norm(busca)
    const lista: Resultado[] = [
      ...(propios.data ?? []).map(p => ({ clave: p.uid, nombre: p.nombre, detalle: `${Math.round(p.kcal)} kcal por porción`, elegido: { tipo: 'propio', p } as Elegido })),
      ...(catalogo.data ?? []).map(a => ({ clave: a.id, nombre: a.nombre, detalle: `${kcalPorcionCatalogo(a)} kcal · ${a.porcion.texto}`, elegido: { tipo: 'alimento', a } as Elegido })),
    ]
    const rango = (r: Resultado) => (r.elegido.tipo === 'propio' ? 0 : recientes.has(r.clave) ? 1 : 2)
    return lista.filter(r => !q || norm(r.nombre).includes(q)).map((r, i) => ({ r, i })).sort((a, b) => rango(a.r) - rango(b.r) || a.i - b.i).map(x => x.r)
  }, [busca, propios.data, catalogo.data, recientes])

  const alGuardarPropio = (p: AlimentoPropio) => { setCreando(false); setElegido({ tipo: 'propio', p }) }

  let cuerpo
  if (elegido) cuerpo = <Cantidad key={elegido.tipo === 'alimento' ? elegido.a.id : elegido.p.uid} elegido={elegido} momento={momento} fecha={fecha} detallado={detallado} onCambiar={() => setElegido(null)} />
  else if (creando) cuerpo = <FormPropio onGuardado={alGuardarPropio} onCancelar={() => setCreando(false)} />
  else {
    cuerpo = (
      <section className="tarjeta bloque">
        <input type="search" className="control" placeholder="Buscar alimento" aria-label="Buscar alimento" value={busca} onChange={ev => setBusca(ev.target.value)} autoComplete="off" />
        {(catalogo.isPending || propios.isPending) && <p className="aviso">Cargando…</p>}
        {catalogo.isError && <p className="aviso aviso--error" role="alert">{catalogo.error.message}</p>}
        <ul className="nutri-extras">
          {resultados.slice(0, MAX_RESULTADOS).map(r => (
            <li key={r.clave} className="nutri-extra">
              <button type="button" className="nutri-resultado" data-testid="resultado" onClick={() => setElegido(r.elegido)}>
                <span className="nutri-extra__nombre">{r.nombre}</span>
                <span className="nutri-extra__kcal">{r.detalle}</span>
              </button>
            </li>
          ))}
        </ul>
        {resultados.length > MAX_RESULTADOS && <p className="bloque__ayuda">Seguí escribiendo para acotar la lista.</p>}
        {catalogo.data && resultados.length === 0 && <p className="bloque__ayuda">No hay resultados.</p>}
        <button type="button" className="boton boton--secundario" onClick={() => setCreando(true)}>No lo encuentro: crear alimento</button>
      </section>
    )
  }

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Registrar" accion={<Link to={volverA(fecha)} className="boton boton--secundario">Volver</Link>} />
      {fecha !== hoy && <p className="bloque__ayuda">Para el {fechaLarga(fecha)}</p>}
      {cuerpo}
    </div>
  )
}
