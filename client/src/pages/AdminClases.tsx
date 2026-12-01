import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { miniatura, useAdminClases, useClases } from '../api/clases'
import type { CategoriaVista, ClaseVista } from '../api/tipos'
import { ConfirmarDialogo } from '../components/ConfirmarDialogo'
import { FormClase } from '../components/clases/FormClase'
import { CabeceraPagina } from '../components/ui/CabeceraPagina'

type Edicion = { tipo: 'nueva'; cat: CategoriaVista } | { tipo: 'editar'; clase: ClaseVista; cat: CategoriaVista }
type Borrar = { tipo: 'clase'; clase: ClaseVista } | { tipo: 'categoria'; cat: CategoriaVista }

const plural = (n: number) => `${n} ${n === 1 ? 'clase' : 'clases'}`

/** Botones subir/bajar: el primero no sube y el último no baja. */
function Orden({ nombre, i, total, mover, ocupado }: { nombre: string; i: number; total: number; mover: (delta: -1 | 1) => void; ocupado: boolean }) {
  return (
    <>
      <button type="button" className="boton boton--texto" aria-label={`Subir ${nombre}`} disabled={ocupado || i === 0} onClick={() => mover(-1)}>
        <ArrowUp size={18} aria-hidden />
      </button>
      <button type="button" className="boton boton--texto" aria-label={`Bajar ${nombre}`} disabled={ocupado || i === total - 1} onClick={() => mover(1)}>
        <ArrowDown size={18} aria-hidden />
      </button>
    </>
  )
}

/** Edición de las clases de Rumbo, solo para la cuenta de Rumbo Fit (el servidor lo vuelve a comprobar). */
export function AdminClases() {
  const clases = useClases()
  const admin = useAdminClases()
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [borrar, setBorrar] = useState<Borrar | null>(null)
  const [nueva, setNueva] = useState<{ nombre: string; pro: boolean } | null>(null)
  const [renombrando, setRenombrando] = useState<{ id: string; nombre: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reordenando, setReordenando] = useState(false)

  const cerrar = () => { setEdicion(null); setError(null) }
  const falla = (e: Error) => setError(e.message)

  const abierta = edicion !== null
  useEffect(() => {
    if (!abierta) return
    const alTeclear = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [abierta])

  if (clases.isPending) return <p className="aviso">Cargando clases…</p>
  if (clases.isError) return <p className="aviso aviso--error" role="alert">No pudimos cargar las clases.</p>
  if (!clases.data.admin) return <Navigate to="/entrenar" replace />

  const categorias = clases.data.categorias.filter(c => c.origen === 'rumbo' && c.id)

  // Se calcula la lista nueva y se renumera entera (0..n-1): el servidor no manda `orden`, así que un intercambio por índice fallaría con huecos.
  const reordenar = (tipo: 'categorias' | 'videos', ids: string[], i: number, delta: -1 | 1) => {
    if (reordenando) return
    setError(null)
    setReordenando(true)
    const nuevo = [...ids]
    ;[nuevo[i], nuevo[i + delta]] = [nuevo[i + delta], nuevo[i]]
    admin.reordenar(tipo, nuevo).catch(falla).finally(() => setReordenando(false))
  }
  const moverCategoria = (i: number, delta: -1 | 1) => reordenar('categorias', categorias.map(c => c.id!), i, delta)
  const moverVideo = (cat: CategoriaVista, i: number, delta: -1 | 1) =>
    reordenar('videos', cat.clases.filter(c => c.origen === 'rumbo').map(c => c.id), i, delta)

  const guardar = (datos: { link: string; titulo: string; minutos: number | null }) => {
    if (!edicion) return
    setError(null)
    const fin = { onSuccess: cerrar, onError: falla }
    if (edicion.tipo === 'nueva') admin.crearVideo.mutate({ categoria_id: edicion.cat.id!, ...datos }, fin)
    else admin.editarVideo.mutate({ id: edicion.clase.id, cambios: datos }, fin)
  }

  const confirmarBorrado = () => {
    if (!borrar) return
    const fin = { onSuccess: () => setBorrar(null), onError: (e: Error) => { setBorrar(null); setError(e.message) } }
    if (borrar.tipo === 'clase') admin.borrarVideo.mutate(borrar.clase.id, fin)
    else admin.borrarCategoria.mutate(borrar.cat.id!, fin)
  }

  const crearCategoria = (ev: React.FormEvent) => {
    ev.preventDefault()
    const nombre = (nueva?.nombre ?? '').trim()
    if (!nueva || !nombre) return
    setError(null)
    admin.crearCategoria.mutate({ nombre, pro: nueva.pro }, { onSuccess: () => setNueva(null), onError: falla })
  }

  const renombrar = (ev: React.FormEvent) => {
    ev.preventDefault()
    const nombre = (renombrando?.nombre ?? '').trim()
    if (!renombrando || !nombre) return
    setError(null)
    admin.editarCategoria.mutate({ id: renombrando.id, cambios: { nombre } }, { onSuccess: () => setRenombrando(null), onError: falla })
  }

  const ocupadoBorrando = admin.borrarVideo.isPending || admin.borrarCategoria.isPending
  const errorFuera = error && !edicion

  return (
    <div className="pagina admin-clases">
      <CabeceraPagina titulo="Editar clases de Rumbo" accion={<Link to="/entrenar" className="enlace">Volver</Link>} />
      <p className="aviso aviso--suave">Solo la cuenta de Rumbo Fit puede cambiar estas clases. Los cambios los ven todos los usuarios.</p>
      {clases.data.sin_conexion && <p className="aviso aviso--suave">Sin conexión con Rumbo: mostramos la última lista guardada.</p>}
      {errorFuera && <p className="aviso aviso--error" role="alert">{error}</p>}

      {categorias.map((cat, i) => {
        const rumbo = cat.clases.filter(c => c.origen === 'rumbo')
        return (
          <section key={cat.ref} className="tarjeta clases__categoria" data-categoria={cat.ref}>
            <div className="clases__encabezado">
              {renombrando?.id === cat.id ? (
                <form className="form-clase" onSubmit={renombrar}>
                  <label className="campo">
                    <span className="campo__etiqueta">Nuevo nombre</span>
                    <input className="control" value={renombrando.nombre} maxLength={60} autoFocus onChange={e => setRenombrando({ id: renombrando.id, nombre: e.target.value })} />
                  </label>
                  <div className="acciones acciones--fin">
                    <button type="button" className="boton boton--secundario" onClick={() => setRenombrando(null)}>Cancelar</button>
                    <button type="submit" className="boton boton--principal" disabled={admin.editarCategoria.isPending}>Guardar nombre</button>
                  </div>
                </form>
              ) : (
                <>
                  <h3 className="clases__nombre">{cat.nombre}</h3>
                  <span className="clases__cantidad">{plural(rumbo.length)}</span>
                  <button type="button" className="boton boton--texto" aria-label={`Renombrar ${cat.nombre}`} onClick={() => { setError(null); setRenombrando({ id: cat.id!, nombre: cat.nombre }) }}>
                    <Pencil size={18} aria-hidden />
                  </button>
                </>
              )}
              <Orden nombre={`categoría ${cat.nombre}`} i={i} total={categorias.length} mover={d => moverCategoria(i, d)} ocupado={reordenando} />
              <button type="button" className="boton boton--texto" aria-label={`Borrar categoría ${cat.nombre}`} onClick={() => setBorrar({ tipo: 'categoria', cat })}>
                <Trash2 size={18} aria-hidden />
              </button>
            </div>

            <label className="campo campo--interruptor">
              <input
                type="checkbox"
                checked={cat.pro}
                disabled={admin.editarCategoria.isPending}
                onChange={e => { setError(null); admin.editarCategoria.mutate({ id: cat.id!, cambios: { pro: e.target.checked } }, { onError: falla }) }}
              />
              <span>Pro</span>
            </label>

            {rumbo.length > 0 && (
              <ul className="clases__lista">
                {rumbo.map((c, j) => (
                  <li key={c.id} className="clase">
                    <span className="clase__enlace">
                      <img className="clase__miniatura" src={miniatura(c.youtube_id)} alt="" loading="lazy" />
                      <span className="clase__texto">
                        <span className="clase__titulo">{c.titulo}</span>
                        {c.minutos != null && <span className="clase__meta">{c.minutos} min</span>}
                      </span>
                    </span>
                    <span className="clase__acciones">
                      <Orden nombre={c.titulo} i={j} total={rumbo.length} mover={d => moverVideo(cat, j, d)} ocupado={reordenando} />
                      <button type="button" className="boton boton--texto" aria-label={`Editar ${c.titulo}`} onClick={() => { setError(null); setEdicion({ tipo: 'editar', clase: c, cat }) }}>
                        <Pencil size={18} aria-hidden />
                      </button>
                      <button type="button" className="boton boton--texto" aria-label={`Borrar ${c.titulo}`} onClick={() => setBorrar({ tipo: 'clase', clase: c })}>
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <button type="button" className="boton boton--texto" onClick={() => { setError(null); setEdicion({ tipo: 'nueva', cat }) }}>+ Agregar clase</button>
          </section>
        )
      })}

      {nueva === null
        ? <button type="button" className="boton boton--secundario" onClick={() => { setError(null); setNueva({ nombre: '', pro: false }) }}>+ Nueva categoría</button>
        : (
          <form className="tarjeta form-clase" onSubmit={crearCategoria}>
            <label className="campo">
              <span className="campo__etiqueta">Nombre de la categoría</span>
              <input className="control" value={nueva.nombre} maxLength={60} autoFocus onChange={e => setNueva({ ...nueva, nombre: e.target.value })} />
            </label>
            <label className="campo campo--interruptor">
              <input type="checkbox" checked={nueva.pro} onChange={e => setNueva({ ...nueva, pro: e.target.checked })} />
              <span>Pro</span>
            </label>
            <div className="acciones acciones--fin">
              <button type="button" className="boton boton--secundario" onClick={() => { setNueva(null); setError(null) }}>Cancelar</button>
              <button type="submit" className="boton boton--principal" disabled={admin.crearCategoria.isPending}>Crear</button>
            </div>
          </form>
        )}

      {edicion && (
        <div className="modal modal--centro" onClick={ev => { if (ev.target === ev.currentTarget) cerrar() }}>
          <div className="modal__caja" role="dialog" aria-modal="true" aria-label={edicion.tipo === 'nueva' ? 'Agregar clase' : 'Editar clase'}>
            <h2 className="modal__titulo">{edicion.tipo === 'nueva' ? 'Agregar clase' : 'Editar clase'}</h2>
            <FormClase
              inicial={edicion.tipo === 'editar' ? { link: `https://youtu.be/${edicion.clase.youtube_id}`, titulo: edicion.clase.titulo, minutos: edicion.clase.minutos } : undefined}
              categoriaNombre={edicion.cat.nombre}
              onGuardar={guardar}
              onCancelar={cerrar}
              ocupado={admin.crearVideo.isPending || admin.editarVideo.isPending}
              error={error}
            />
          </div>
        </div>
      )}

      {borrar && (
        <ConfirmarDialogo
          titulo={borrar.tipo === 'clase' ? '¿Borrar esta clase?' : '¿Borrar esta categoría?'}
          mensaje={borrar.tipo === 'clase' ? `Se borra “${borrar.clase.titulo}” para todos los usuarios.` : `Se borra con sus clases para todos los usuarios`}
          ocupado={ocupadoBorrando}
          onConfirmar={confirmarBorrado}
          onCancelar={() => setBorrar(null)}
        />
      )}
    </div>
  )
}
