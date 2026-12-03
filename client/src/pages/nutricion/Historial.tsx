import { useState } from 'react'
import { Link } from 'react-router-dom'
import { sumarDias, urlExportarRegistro, useHistorial } from '../../api/nutricion'
import type { SemanaHistorial } from '../../api/tipos'
import { usePersonaActiva } from '../../app/PersonaContext'
import { BarrasCalorias } from '../../components/nutricion/BarrasCalorias'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { aFecha, miles } from '../../lib/formato'

/** Cerca de la meta = dentro del 10 %. Sin meta no hay color. */
function cercania(valor: number, meta: number): 'bien' | 'aviso' {
  return Math.abs(valor - meta) <= 0.1 * meta ? 'bien' : 'aviso'
}

const mes = (f: string) => aFecha(f).toLocaleDateString('es-AR', { month: 'short' }).replace(/\./g, '')

/** "1 al 7 dic", o "29 dic al 4 ene" si cambia el mes. */
function rango(lunes: string): string {
  const fin = sumarDias(lunes, 6)
  const d1 = aFecha(lunes).getDate()
  const d2 = aFecha(fin).getDate()
  return mes(lunes) === mes(fin) ? `${d1} al ${d2} ${mes(fin)}` : `${d1} ${mes(lunes)} al ${d2} ${mes(fin)}`
}

function Dato({ texto, valor, meta }: { texto: string; valor: number; meta: number | undefined }) {
  const clase = meta === undefined ? '' : ` nutri-historial__dato--${cercania(valor, meta)}`
  return <span className={`nutri-historial__dato${clase}`}>{texto}</span>
}

function Semana({ s }: { s: SemanaHistorial }) {
  const [abierta, setAbierta] = useState(false)
  const p = s.promedio
  return (
    <li className="tarjeta nutri-historial__semana">
      <button type="button" className="nutri-historial__cabecera" aria-expanded={abierta} onClick={() => setAbierta(a => !a)}>
        <strong>{rango(s.semana)}</strong>
        <span>{`${s.dias_anotados} de ${s.dias_pasados} días anotados`}</span>
        {p ? (
          <>
            <Dato texto={`${miles(p.kcal)} kcal promedio${s.meta ? ` · meta ${miles(s.meta.kcal)}` : ''}`} valor={p.kcal} meta={s.meta?.kcal} />
            <Dato texto={`Proteína ${Math.round(p.prot)} g promedio${s.meta ? ` · meta ${Math.round(s.meta.prot)} g` : ''}`} valor={p.prot} meta={s.meta?.prot} />
          </>
        ) : <span className="nutri-historial__dato">Sin días anotados</span>}
      </button>
      {abierta && <BarrasCalorias dias={s.dias} meta={s.meta?.kcal ?? null} />}
    </li>
  )
}

export function Historial() {
  const { persona } = usePersonaActiva()
  const historial = useHistorial()
  let cuerpo
  if (historial.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (historial.isError) cuerpo = <p className="aviso aviso--error" role="alert">{historial.error.message}</p>
  else if (historial.data.semanas.every(s => s.dias_anotados === 0)) cuerpo = <p className="aviso">Todavía no anotaste comidas.</p>
  else cuerpo = <ul className="nutri-historial">{historial.data.semanas.map(s => <Semana key={s.semana} s={s} />)}</ul>

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Historial" accion={<Link to="/nutricion" className="boton boton--secundario">Hoy</Link>} />
      {cuerpo}
      <div className="acciones">
        <a className="boton boton--secundario" href={urlExportarRegistro(persona.id)} download>Descargar mi registro (CSV)</a>
      </div>
    </div>
  )
}
