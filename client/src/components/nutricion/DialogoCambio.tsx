import { useEffect, useRef } from 'react'
import { useCambios, type useRegistrar } from '../../api/nutricion'
import type { MomentoComida } from '../../api/tipos'
import { FotoAlimento } from './FotoAlimento'

interface Props {
  semana: string
  fecha: string
  momento: MomentoComida
  nombreMomento: string
  /** La misma mutación que usa la página: así la casilla de la comida queda bloqueada mientras se elige. */
  registrar: ReturnType<typeof useRegistrar>
  onCerrar: () => void
}

/** Opciones equivalentes para cambiar una comida del plan; elegir una la registra como comida del día. */
export function DialogoCambio({ semana, fecha, momento, nombreMomento, registrar, onCerrar }: Props) {
  const cambios = useCambios(semana, fecha, momento, true)
  const cerrar = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cerrar.current?.focus()
    const alTeclear = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  const elegir = (receta_id: string) =>
    registrar.mutate({ fecha, origen: 'cambio', semana, momento, receta_id }, { onSuccess: onCerrar })

  return (
    <div className="modal modal--centro" onClick={ev => { if (ev.target === ev.currentTarget) onCerrar() }}>
      <div className="modal__caja" role="dialog" aria-modal="true" aria-labelledby="cambio-titulo">
        <h2 id="cambio-titulo" className="modal__titulo">Cambiar {nombreMomento.toLowerCase()}</h2>
        {cambios.isPending && <p className="bloque__ayuda">Buscando opciones…</p>}
        {cambios.isError && <p className="aviso aviso--error" role="alert">{cambios.error.message}</p>}
        {cambios.data && cambios.data.opciones.length === 0 && <p className="bloque__ayuda">No encontramos otra opción con tus restricciones</p>}
        {cambios.data && cambios.data.opciones.length > 0 && (
          <ul className="nutri-opciones">
            {cambios.data.opciones.map(o => (
              <li key={o.receta_id} className="nutri-cambio">
                <FotoAlimento id={o.foto} />
                <span className="nutri-cambio__texto">
                  <strong>{o.nombre}</strong>
                  <span className="bloque__ayuda">{Math.round(o.kcal)} kcal · P {Math.round(o.prot)} g · C {Math.round(o.carb)} g · G {Math.round(o.grasa)} g</span>
                </span>
                <button type="button" className="boton" disabled={registrar.isPending} onClick={() => elegir(o.receta_id)} aria-label={`Elegir ${o.nombre}`}>Elegir</button>
              </li>
            ))}
          </ul>
        )}
        {registrar.isError && <p className="aviso aviso--error" role="alert">{registrar.error.message}</p>}
        <div className="acciones acciones--fin">
          <button ref={cerrar} type="button" className="boton boton--secundario" onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}
