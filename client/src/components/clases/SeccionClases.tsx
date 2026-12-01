import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import {
  miniatura, useBorrarCategoriaPropia, useBorrarClasePropia, useClases, useGuardarCategoriaPropia, useGuardarClasePropia,
} from '../../api/clases'
import type { CategoriaVista, ClaseVista } from '../../api/tipos'
import { ConfirmarDialogo } from '../ConfirmarDialogo'
import { FormClase } from './FormClase'

type Edicion =
  | { tipo: 'nueva'; cat: CategoriaVista }
  | { tipo: 'editar'; clase: ClaseVista; cat: CategoriaVista }
type Borrar = { tipo: 'clase'; clase: ClaseVista } | { tipo: 'categoria'; cat: CategoriaVista }

const plural = (n: number) => `${n} ${n === 1 ? 'clase' : 'clases'}`

function Miniatura({ id }: { id: string }) {
  const [rota, setRota] = useState(false)
  return rota
    ? <span className="clase__miniatura clase__miniatura--respaldo" aria-hidden />
    : <img className="clase__miniatura" src={miniatura(id)} alt="" loading="lazy" onError={() => setRota(true)} />
}

function Marca({ origen }: { origen: 'rumbo' | 'propia' }) {
  return <span className={`clase-marca clase-marca--${origen}`}>{origen === 'rumbo' ? 'Rumbo' : 'Mía'}</span>
}

export function SeccionClases() {
  const clases = useClases()
  const guardarClase = useGuardarClasePropia()
  const borrarClase = useBorrarClasePropia()
  const guardarCat = useGuardarCategoriaPropia()
  const borrarCat = useBorrarCategoriaPropia()
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [borrar, setBorrar] = useState<Borrar | null>(null)
  const [nuevaCat, setNuevaCat] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cerrar = () => { setEdicion(null); setError(null) }

  const guardar = (datos: { link: string; titulo: string; minutos: number | null }) => {
    if (!edicion) return
    setError(null)
    const alTerminar = { onSuccess: cerrar, onError: (e: Error) => setError(e.message) }
    if (edicion.tipo === 'nueva') guardarClase.mutate({ categoria_ref: edicion.cat.ref, ...datos }, alTerminar)
    else guardarClase.mutate({ id: edicion.clase.id, ...datos }, alTerminar)
  }

  const confirmarBorrado = () => {
    if (!borrar) return
    const fin = { onSuccess: () => setBorrar(null), onError: (e: Error) => { setBorrar(null); setError(e.message) } }
    if (borrar.tipo === 'clase') borrarClase.mutate(borrar.clase.id, fin)
    else borrarCat.mutate(borrar.cat.id!, fin)
  }

  const crearCategoria = (ev: React.FormEvent) => {
    ev.preventDefault()
    const nombre = (nuevaCat ?? '').trim()
    if (!nombre) return
    setError(null)
    guardarCat.mutate({ nombre }, { onSuccess: () => setNuevaCat(null), onError: e => setError(e.message) })
  }

  const abierta = edicion !== null
  useEffect(() => {
    if (!abierta) return
    const alTeclear = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { setEdicion(null); setError(null) } }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [abierta])

  const datos = clases.data
  return (
    <section id="clases" className="seccion clases" aria-labelledby="clases-titulo">
      <div className="clases__cabecera">
        <h2 id="clases-titulo" className="seccion__titulo">Clases</h2>
        {datos?.admin && <Link to="/clases/editar" className="enlace">Editar clases de Rumbo</Link>}
      </div>

      {clases.isPending && <p className="aviso">Cargando clases…</p>}
      {clases.isError && <p className="aviso aviso--error" role="alert">No pudimos cargar las clases.</p>}
      {datos?.sin_conexion && <p className="aviso aviso--suave">Sin conexión con Rumbo: mostramos la última lista guardada.</p>}
      {error && !edicion && nuevaCat === null && <p className="aviso aviso--error" role="alert">{error}</p>}

      {datos?.categorias.map(cat => {
        const propia = cat.origen === 'propia'
        return (
          <div key={cat.ref} className="tarjeta clases__categoria" data-categoria={cat.ref}>
            <div className="clases__encabezado">
              <h3 className="clases__nombre">{cat.nombre}</h3>
              {cat.origen !== 'auto' && <Marca origen={propia ? 'propia' : 'rumbo'} />}
              <span className="clases__cantidad">{plural(cat.cantidad)}</span>
              {propia && (
                <button type="button" className="boton boton--texto" aria-label={`Borrar categoría ${cat.nombre}`} onClick={() => setBorrar({ tipo: 'categoria', cat })}>
                  <Trash2 size={18} aria-hidden />
                </button>
              )}
            </div>

            {cat.bloqueada && <p className="aviso aviso--suave">Disponible con el plan Pro</p>}

            {cat.clases.length > 0 && (
              <ul className="clases__lista">
                {cat.clases.map(c => (
                  <li key={`${c.origen}:${c.id}`} className="clase">
                    <Link to={`/clase/${c.origen}/${c.id}`} className="clase__enlace">
                      <Miniatura id={c.youtube_id} />
                      <span className="clase__texto">
                        <span className="clase__titulo">{c.titulo}</span>
                        <span className="clase__meta">
                          <Marca origen={c.origen} />
                          {c.minutos != null && <span>{c.minutos} min</span>}
                        </span>
                      </span>
                    </Link>
                    {c.origen === 'propia' && (
                      <span className="clase__acciones">
                        <button type="button" className="boton boton--texto" aria-label={`Editar ${c.titulo}`} onClick={() => { setError(null); setEdicion({ tipo: 'editar', clase: c, cat }) }}>
                          <Pencil size={18} aria-hidden />
                        </button>
                        <button type="button" className="boton boton--texto" aria-label={`Borrar ${c.titulo}`} onClick={() => setBorrar({ tipo: 'clase', clase: c })}>
                          <Trash2 size={18} aria-hidden />
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {!cat.bloqueada && cat.origen !== 'auto' && (
              <button type="button" className="boton boton--texto" onClick={() => { setError(null); setEdicion({ tipo: 'nueva', cat }) }}>+ Agregar clase</button>
            )}
          </div>
        )
      })}

      {datos && (
        nuevaCat === null
          ? <button type="button" className="boton boton--secundario" onClick={() => { setError(null); setNuevaCat('') }}>+ Nueva categoría</button>
          : (
            <form className="tarjeta form-clase" onSubmit={crearCategoria}>
              <label className="campo">
                <span className="campo__etiqueta">Nombre de la categoría</span>
                <input className="control" value={nuevaCat} maxLength={60} onChange={e => setNuevaCat(e.target.value)} autoFocus />
              </label>
              {error && <p className="aviso aviso--error" role="alert">{error}</p>}
              <div className="acciones acciones--fin">
                <button type="button" className="boton boton--secundario" onClick={() => { setNuevaCat(null); setError(null) }}>Cancelar</button>
                <button type="submit" className="boton boton--principal" disabled={guardarCat.isPending}>Crear</button>
              </div>
            </form>
          )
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
              ocupado={guardarClase.isPending}
              error={error}
            />
          </div>
        </div>
      )}

      {borrar && (
        <ConfirmarDialogo
          titulo={borrar.tipo === 'clase' ? '¿Borrar esta clase?' : '¿Borrar esta categoría?'}
          mensaje={borrar.tipo === 'clase' ? `Se borra “${borrar.clase.titulo}” de tus clases.` : `Se borra “${borrar.cat.nombre}” y las clases que tiene.`}
          ocupado={borrarClase.isPending || borrarCat.isPending}
          onConfirmar={confirmarBorrado}
          onCancelar={() => setBorrar(null)}
        />
      )}
    </section>
  )
}
