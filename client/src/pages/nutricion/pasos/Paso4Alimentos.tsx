import { useState } from 'react'
import { fotoAlimento } from '../../../api/nutricion'
import type { AlimentoCatalogo } from '../../../api/tipos'
import { NOMBRE_GRUPO, tieneProteina, type PropsPaso } from './comun'

function Foto({ a }: { a: AlimentoCatalogo }) {
  const [rota, setRota] = useState(false)
  if (rota) return <span className="nutri-foto nutri-foto--icono" aria-hidden>{NOMBRE_GRUPO[a.grupo]?.[0] ?? '·'}</span>
  return <img className="nutri-foto" src={fotoAlimento(a.id)} alt="" loading="lazy" onError={() => setRota(true)} />
}

export function Paso4Alimentos({ datos, cambiar, catalogo }: PropsPaso & { catalogo: AlimentoCatalogo[] }) {
  const lista = catalogo.filter(a => !a.retirado)
  const marcados = new Set(datos.disponibles ?? [])
  const fijar = (ids: Iterable<string>) => cambiar({ disponibles: [...new Set(ids)] })
  const grupos = [...new Set(lista.map(a => a.grupo))]
  const hayProteina = lista.some(a => marcados.has(a.id) && tieneProteina(a))
  return (
    <>
      <h2 className="seccion__titulo">Alimentos que conseguís</h2>
      <div className="nutri-acciones">
        <button type="button" className="boton boton--secundario" onClick={() => fijar(lista.filter(a => a.basico).map(a => a.id))}>Solo lo básico</button>
      </div>
      {!hayProteina && <p className="aviso aviso--suave">Tildá al menos un alimento con proteína (carnes, huevos, legumbres o lácteos).</p>}
      {grupos.map(g => {
        const items = lista.filter(a => a.grupo === g)
        const todos = items.every(a => marcados.has(a.id))
        return (
          <fieldset key={g} className="nutri-grupo" aria-label={NOMBRE_GRUPO[g] ?? g}>
            <div className="nutri-grupo__cabeza">
              <h3 className="nutri-grupo__titulo" aria-hidden>{NOMBRE_GRUPO[g] ?? g}</h3>
              <button type="button" className="boton boton--texto" onClick={() => fijar(todos ? [...marcados].filter(id => !items.some(a => a.id === id)) : [...marcados, ...items.map(a => a.id)])}>Todo el grupo</button>
            </div>
            <div className="nutri-alimentos">
              {items.map(a => (
                <label key={a.id} className={`nutri-alimento${marcados.has(a.id) ? ' nutri-alimento--on' : ''}`}>
                  <input type="checkbox" checked={marcados.has(a.id)} onChange={() => { const n = new Set(marcados); if (!n.delete(a.id)) n.add(a.id); fijar(n) }} />
                  <Foto a={a} />
                  <span>{a.nombre}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )
      })}
    </>
  )
}
