import { Link } from 'react-router-dom'
import { useCreditos } from '../../api/nutricion'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'

/** Solo se enlaza si empieza con https:// (nunca un esquema raro como javascript:). */
const seguro = (url: string | null | undefined): url is string => !!url && url.startsWith('https://')

export function Creditos() {
  const creditos = useCreditos()
  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Créditos de fotos" accion={<Link to="/ajustes" className="boton boton--secundario">Ajustes</Link>} />
      <p className="bloque__ayuda">Las fotos de alimentos y comidas son de dominio público o de autores que las comparten con licencia abierta.</p>
      {creditos.isPending && <p className="aviso">Cargando…</p>}
      {creditos.isError && <p className="aviso aviso--error" role="alert">{creditos.error.message}</p>}
      {creditos.data && (
        <ul className="nutri-creditos">
          {creditos.data.map(c => (
            <li key={c.id} className="tarjeta nutri-credito-fila">
              <span>{c.autor}</span>
              {seguro(c.licencia_url)
                ? <a href={c.licencia_url} target="_blank" rel="noopener noreferrer">{c.licencia}</a>
                : <span>{c.licencia}</span>}
              {c.nota && <span className="bloque__ayuda">· {c.nota}</span>}
              {seguro(c.original_url) && <a href={c.original_url} target="_blank" rel="noopener noreferrer">Original</a>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
