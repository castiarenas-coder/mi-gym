import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'
import { Settings } from 'lucide-react'
import { SECCIONES } from './rutas'

interface Props { onCerrar: () => void }

/** Hoja del celular con las secciones que no caben en la barra de abajo, más Ajustes. */
export function HojaMas({ onCerrar }: Props) {
  const primero = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    primero.current?.focus()
    const alTeclear = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  const enlaces = [...SECCIONES.filter(s => !s.movil), { ruta: '/ajustes', etiqueta: 'Ajustes', icono: Settings }]
  return (
    <div className="hoja" onClick={ev => { if (ev.target === ev.currentTarget) onCerrar() }}>
      <div className="hoja__caja" role="dialog" aria-modal="true" aria-label="Más">
        {enlaces.map(({ ruta, etiqueta, icono: Icono }, i) => (
          <NavLink key={ruta} ref={i === 0 ? primero : undefined} to={ruta} className="hoja__item" onClick={onCerrar}>
            <Icono size={24} aria-hidden />
            <span>{etiqueta}</span>
          </NavLink>
        ))}
      </div>
    </div>
  )
}
