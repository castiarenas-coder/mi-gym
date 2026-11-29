import { Link } from 'react-router-dom'
import { ChevronRight, Footprints } from 'lucide-react'
import { useCarrerasPaginadas } from '../../api/carreras'
import type { CarreraItem } from '../../api/tipos'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { EstadoVacio } from '../../components/ui/EstadoVacio'
import { fechaConDia, reloj } from '../../lib/formato'
import { distancia, ritmo } from '../../lib/ritmo'

const PAGINA = 50

/** Una carrera en una lista: fecha, título y, abajo, distancia, tiempo y ritmo. */
export function FilaCarrera({ c }: { c: CarreraItem }) {
  return (
    <Link to={`/correr/${c.id}`} className="historial__item">
      <span className="historial__fecha">{fechaConDia(c.inicio)}</span>
      <span className="historial__texto">
        <strong>{c.titulo}</strong>
        <span>{distancia(c.distancia_m)} · {reloj(c.duracion_s)} · {ritmo(c.ritmo_s_km)}</span>
      </span>
      <ChevronRight size={20} aria-hidden />
    </Link>
  )
}

export function HistorialCarreras() {
  const lista = useCarrerasPaginadas(PAGINA)
  const items = lista.data?.pages.flatMap(p => p.items) ?? []

  return (
    <div className="pagina">
      <Link to="/correr" className="volver">Volver a Correr</Link>
      <CabeceraPagina titulo="Historial de carreras" />
      {lista.isPending && <p className="aviso">Cargando carreras…</p>}
      {lista.isError && <p className="aviso aviso--error" role="alert">No pudimos cargar tus carreras.</p>}
      {lista.isSuccess && items.length === 0 && (
        <EstadoVacio icono={Footprints} titulo="Todavía no registraste carreras." texto="Cuando termines una con la app del celular, queda guardada acá." />
      )}
      <ul className="historial">
        {items.map(c => <li key={c.id}><FilaCarrera c={c} /></li>)}
      </ul>
      {lista.hasNextPage && (
        <button type="button" className="boton boton--secundario" disabled={lista.isFetchingNextPage} onClick={() => void lista.fetchNextPage()}>Ver más</button>
      )}
    </div>
  )
}
