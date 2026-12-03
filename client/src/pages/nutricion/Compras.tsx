import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { lunesDe, useCompras } from '../../api/nutricion'
import { ErrorApi } from '../../api/cliente'
import type { ListaCompras } from '../../api/tipos'
import { usePersonaActiva } from '../../app/PersonaContext'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { aFecha } from '../../lib/formato'
import { useHoy } from './useHoy'
import { borrarTildes, guardarTildes, leerTildes } from './tildesCompras'

const FECHA = /^\d{4}-\d{2}-\d{2}$/

function Lista({ lista, personaId }: { lista: ListaCompras; personaId: number }) {
  const [tildados, setTildados] = useState(() => leerTildes(personaId, lista.semana))
  const cambiar = (id: string, marcado: boolean) => {
    const sig = marcado ? [...tildados.filter(x => x !== id), id] : tildados.filter(x => x !== id)
    setTildados(sig)
    guardarTildes(personaId, lista.semana, sig)
  }
  // Los ids guardados que ya no están en la lista (cambió el plan o "desde") se ignoran al dibujar.
  const marcado = (id: string) => tildados.includes(id)
  return (
    <>
      {lista.gondolas.map(g => {
        const items = [...g.items.filter(i => !marcado(i.alimento_id)), ...g.items.filter(i => marcado(i.alimento_id))]
        return (
          <section key={g.gondola} className="tarjeta bloque" aria-label={g.titulo}>
            <h2 className="bloque__titulo">{g.titulo}</h2>
            <ul className="nutri-compras">
              {items.map(i => (
                <li key={i.alimento_id} className={`nutri-compra${marcado(i.alimento_id) ? ' nutri-compra--tildada' : ''}`}>
                  <label className="nutri-fila">
                    <input type="checkbox" checked={marcado(i.alimento_id)} onChange={ev => cambiar(i.alimento_id, ev.target.checked)} />
                    <span className="nutri-compra__texto">
                      <strong>{i.nombre}</strong>
                      <span>{i.cantidad_texto}{i.detalle_texto && <> <span className="nutri-compra__detalle">{i.detalle_texto}</span></>}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {lista.despensa.length > 0 && (
        <section className="tarjeta bloque" aria-label="Seguro ya tenés">
          <h2 className="bloque__titulo">Seguro ya tenés</h2>
          <ul className="nutri-compras nutri-compras--despensa">
            {lista.despensa.map(d => <li key={d.alimento_id}>{d.nombre}</li>)}
          </ul>
        </section>
      )}
      {tildados.length > 0 && (
        <div className="acciones">
          <button type="button" className="boton boton--secundario" onClick={() => { borrarTildes(personaId, lista.semana); setTildados([]) }}>Destildar todo</button>
        </div>
      )}
    </>
  )
}

export function Compras() {
  const { persona } = usePersonaActiva()
  const [params] = useSearchParams()
  const hoy = useHoy()
  const actualLunes = lunesDe(aFecha(hoy))
  const pedida = params.get('semana')
  const semana = pedida && FECHA.test(pedida) ? pedida : actualLunes
  const actual = semana === actualLunes
  const [todaLaSemana, setTodaLaSemana] = useState(false)
  const desde = actual && !todaLaSemana ? hoy : semana
  const compras = useCompras(semana, desde)

  let cuerpo
  if (compras.isPending) cuerpo = <p className="aviso">Armando tu lista…</p>
  else if (compras.isError) {
    const e = compras.error
    cuerpo = e instanceof ErrorApi && e.estado === 404
      ? <p className="aviso">Todavía no armaste el plan de esta semana. <Link to="/nutricion">Ir a Hoy</Link></p>
      : <p className="aviso aviso--error" role="alert">{e.message}</p>
  } else cuerpo = <Lista key={`${semana}|${desde}`} lista={compras.data} personaId={persona.id} />

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Lista de compras" accion={<Link to="/nutricion" className="boton boton--secundario">Hoy</Link>} />
      {actual && (
        <div className="nutri-compras__desde">
          <button type="button" className={`chip${!todaLaSemana ? ' chip--activo' : ''}`} aria-pressed={!todaLaSemana} onClick={() => setTodaLaSemana(false)}>Desde hoy</button>
          <button type="button" className={`chip${todaLaSemana ? ' chip--activo' : ''}`} aria-pressed={todaLaSemana} onClick={() => setTodaLaSemana(true)}>Toda la semana</button>
        </div>
      )}
      {cuerpo}
      <p className="bloque__ayuda">Cantidades aproximadas para tu plan. Revisá lo que ya tenés.</p>
    </div>
  )
}
