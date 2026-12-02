import { useState } from 'react'
import type { Alergeno, AlimentoCatalogo, Carne, EtiquetaDieta } from '../../../api/tipos'
import { alternar, type PropsPaso } from './comun'

const RESTRICCIONES: { valor: EtiquetaDieta; texto: string }[] = [
  { valor: 'vegetariano', texto: 'Vegetariano' }, { valor: 'vegano', texto: 'Vegano' }, { valor: 'sin_tacc', texto: 'Sin TACC' }, { valor: 'sin_lactosa', texto: 'Sin lactosa' },
]
const ALERGIAS: { valor: Alergeno; texto: string }[] = [
  { valor: 'gluten', texto: 'Gluten' }, { valor: 'leche', texto: 'Leche' }, { valor: 'huevo', texto: 'Huevo' }, { valor: 'mani', texto: 'Maní' },
  { valor: 'frutos_secos', texto: 'Frutos secos' }, { valor: 'pescado', texto: 'Pescado' }, { valor: 'mariscos', texto: 'Mariscos' }, { valor: 'soja', texto: 'Soja' },
]
const NO_COMO: { valor: Carne; texto: string }[] = [{ valor: 'cerdo', texto: 'Cerdo' }, { valor: 'pescado', texto: 'Pescado' }]

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function Chips<T extends string>({ nombre, opciones, valor, alCambiar }: { nombre: string; opciones: { valor: T; texto: string }[]; valor: T[]; alCambiar: (v: T[]) => void }) {
  return (
    <div className="campo">
      <span className="campo__etiqueta">{nombre}</span>
      <div className="chips" role="group" aria-label={nombre}>
        {opciones.map(o => (
          <button key={o.valor} type="button" className={`chip${valor.includes(o.valor) ? ' chip--activo' : ''}`} aria-pressed={valor.includes(o.valor)} onClick={() => alCambiar(alternar(valor, o.valor))}>{o.texto}</button>
        ))}
      </div>
    </div>
  )
}

export function Paso3Restricciones({ datos, cambiar, catalogo }: PropsPaso & { catalogo: AlimentoCatalogo[] }) {
  const [q, setQ] = useState('')
  const no = datos.no_me_gusta ?? []
  const nombre = (id: string) => catalogo.find(a => a.id === id)?.nombre ?? id
  const hallados = q.trim().length < 2 ? [] : catalogo.filter(a => !a.retirado && !no.includes(a.id) && sinTildes(a.nombre).includes(sinTildes(q.trim()))).slice(0, 8)
  return (
    <>
      <h2 className="seccion__titulo">Restricciones</h2>
      <Chips nombre="Tu forma de comer" opciones={RESTRICCIONES} valor={datos.restricciones ?? []} alCambiar={v => cambiar({ restricciones: v })} />
      <Chips nombre="Alergias" opciones={ALERGIAS} valor={datos.alergias ?? []} alCambiar={v => cambiar({ alergias: v })} />
      <Chips nombre="No como" opciones={NO_COMO} valor={datos.no_como ?? []} alCambiar={v => cambiar({ no_como: v })} />
      <div className="campo">
        <span className="campo__etiqueta">No me gusta</span>
        <input type="search" className="control" aria-label="No me gusta" placeholder="Buscá un alimento" value={q} onChange={ev => setQ(ev.target.value)} />
        {hallados.length > 0 && (
          <div className="chips">
            {hallados.map(a => <button key={a.id} type="button" className="chip" aria-label={`Agregar ${a.nombre}`} onClick={() => { cambiar({ no_me_gusta: [...no, a.id] }); setQ('') }}>+ {a.nombre}</button>)}
          </div>
        )}
        {no.length > 0 && (
          <div className="chips">
            {no.map(id => <button key={id} type="button" className="chip chip--activo" aria-label={`Quitar ${nombre(id)}`} onClick={() => cambiar({ no_me_gusta: no.filter(x => x !== id) })}>{nombre(id)} ×</button>)}
          </div>
        )}
      </div>
    </>
  )
}
