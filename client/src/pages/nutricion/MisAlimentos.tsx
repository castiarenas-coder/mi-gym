import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { useBorrarPropio, usePropios } from '../../api/nutricion'
import type { AlimentoPropio } from '../../api/tipos'
import { ConfirmarDialogo } from '../../components/ConfirmarDialogo'
import { FormPropio } from '../../components/nutricion/FormPropio'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'

export function MisAlimentos() {
  const propios = usePropios()
  const borrar = useBorrarPropio()
  const [editando, setEditando] = useState<AlimentoPropio | 'nuevo' | null>(null)
  const [borrando, setBorrando] = useState<AlimentoPropio | null>(null)

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Mis alimentos" accion={<Link to="/nutricion" className="boton boton--secundario">Volver</Link>} />
      {editando ? (
        <FormPropio inicial={editando === 'nuevo' ? undefined : editando} onGuardado={() => setEditando(null)} onCancelar={() => setEditando(null)} />
      ) : (
        <section className="tarjeta bloque">
          <p className="bloque__ayuda">Alimentos que cargás vos, con sus valores por porción. Cambiarlos o borrarlos no modifica lo que ya registraste.</p>
          {propios.isPending && <p className="aviso">Cargando…</p>}
          {propios.isError && <p className="aviso aviso--error" role="alert">{propios.error.message}</p>}
          {propios.data && propios.data.length === 0 && <p className="bloque__ayuda">Todavía no cargaste ningún alimento.</p>}
          {propios.data && propios.data.length > 0 && (
            <ul className="nutri-extras">
              {propios.data.map(p => (
                <li key={p.uid} className="nutri-extra">
                  <span className="nutri-extra__nombre">{p.nombre}</span>
                  <span className="nutri-extra__kcal">{Math.round(p.kcal)} kcal{p.porcion_texto ? ` · ${p.porcion_texto}` : ''}</span>
                  <button type="button" className="icono-boton" aria-label={`Editar ${p.nombre}`} onClick={() => setEditando(p)}><Pencil size={16} aria-hidden /></button>
                  <button type="button" className="icono-boton" aria-label={`Borrar ${p.nombre}`} onClick={() => setBorrando(p)}><Trash2 size={16} aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="boton" onClick={() => setEditando('nuevo')}>Nuevo alimento</button>
        </section>
      )}
      {borrando && (
        <ConfirmarDialogo
          titulo={`¿Borrar ${borrando.nombre}?`} mensaje="Lo que ya registraste con este alimento no cambia." ocupado={borrar.isPending}
          onCancelar={() => setBorrando(null)}
          onConfirmar={() => borrar.mutate(borrando.uid, { onSuccess: () => setBorrando(null) })}
        />
      )}
      {borrar.isError && <p className="aviso aviso--error" role="alert">{borrar.error.message}</p>}
    </div>
  )
}
