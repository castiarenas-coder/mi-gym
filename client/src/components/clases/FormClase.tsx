import { useEffect, useRef, useState } from 'react'
import { idDeYoutube, tituloDeVideo, urlBusqueda, type DatosClase } from '../../api/clases'

interface Props {
  inicial?: { link?: string; titulo?: string; minutos?: number | null }
  categoriaNombre: string
  onGuardar: (datos: DatosClase) => void
  onCancelar: () => void
  ocupado?: boolean
  error?: string | null
}

/** Formulario de una clase: link de YouTube (se valida al escribir), título (se completa solo) y minutos. */
export function FormClase({ inicial, categoriaNombre, onGuardar, onCancelar, ocupado = false, error = null }: Props) {
  const [link, setLink] = useState(inicial?.link ?? '')
  const [titulo, setTitulo] = useState(inicial?.titulo ?? '')
  const [minutos, setMinutos] = useState(inicial?.minutos != null ? String(inicial.minutos) : '')
  const [intento, setIntento] = useState(false)
  const tituloTocado = useRef(Boolean(inicial?.titulo))
  const id = idDeYoutube(link)
  const minN = minutos.trim() === '' ? null : Number(minutos)
  const minutosMal = minN !== null && (!Number.isFinite(minN) || minN < 1 || minN > 240)
  const invalido = link.trim() !== '' && id === null

  useEffect(() => {
    if (!id || tituloTocado.current) return
    let vigente = true
    tituloDeVideo(id).then(t => { if (vigente && t && !tituloTocado.current) setTitulo(t) }).catch(() => { /* el título se escribe a mano */ })
    return () => { vigente = false }
  }, [id])

  const enviar = (ev: React.FormEvent) => {
    ev.preventDefault()
    setIntento(true)
    const min = minutos.trim() === '' ? null : Number(minutos)
    if (!id || !titulo.trim() || (min !== null && (!Number.isFinite(min) || min < 1 || min > 240))) return
    onGuardar({ link: link.trim(), titulo: titulo.trim(), minutos: min === null ? null : Math.round(min) })
  }

  return (
    <form className="form-clase" onSubmit={enviar} noValidate>
      <label className="campo">
        <span className="campo__etiqueta">Link de YouTube</span>
        <input className="control" inputMode="url" autoComplete="off" value={link} onChange={e => setLink(e.target.value)} aria-invalid={invalido} />
      </label>
      {invalido && <p className="aviso aviso--error" role="alert">Ese link no es de un video de YouTube</p>}
      <a className="enlace" href={urlBusqueda(categoriaNombre)} target="_blank" rel="noopener noreferrer">Buscar en YouTube</a>
      <label className="campo">
        <span className="campo__etiqueta">Título</span>
        <input className="control" value={titulo} maxLength={100} onChange={e => { tituloTocado.current = true; setTitulo(e.target.value) }} />
      </label>
      <label className="campo">
        <span className="campo__etiqueta">Minutos (opcional)</span>
        <input className="control" inputMode="numeric" value={minutos} onChange={e => setMinutos(e.target.value.replace(/\D/g, ''))} />
      </label>
      {intento && !invalido && !id && <p className="aviso aviso--error" role="alert">Pegá el link del video.</p>}
      {intento && id && !titulo.trim() && <p className="aviso aviso--error" role="alert">Poné un título.</p>}
      {intento && minutosMal && <p className="aviso aviso--error" role="alert">Los minutos deben ser entre 1 y 240</p>}
      {error && <p className="aviso aviso--error" role="alert">{error}</p>}
      <div className="acciones acciones--fin">
        <button type="button" className="boton boton--secundario" onClick={onCancelar} disabled={ocupado}>Cancelar</button>
        <button type="submit" className="boton boton--principal" disabled={ocupado}>Guardar</button>
      </div>
    </form>
  )
}
