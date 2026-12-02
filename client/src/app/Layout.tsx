import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Ellipsis, Settings } from 'lucide-react'
import { AvatarPersona } from '../components/AvatarPersona'
import { Marca } from '../components/ui/Marca'
import { HojaMas } from './HojaMas'
import { usePersonaActiva } from './PersonaContext'
import { SECCIONES } from './rutas'

const CONSULTA_MOVIL = '(max-width: 899px)'

/** true en el celular (< 900 px). Sin matchMedia (pruebas, navegadores raros) se asume la PC. */
function useEsMovil(): boolean {
  const leer = () => typeof window.matchMedia === 'function' && window.matchMedia(CONSULTA_MOVIL).matches
  const [movil, setMovil] = useState(leer)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(CONSULTA_MOVIL)
    const alCambiar = () => setMovil(mq.matches)
    alCambiar()
    mq.addEventListener('change', alCambiar)
    return () => mq.removeEventListener('change', alCambiar)
  }, [])
  return movil
}

// Celular: barra superior fina (marca, persona, ajustes) + barra inferior con las secciones principales y "Más".
// PC (>= 900 px): `.lateral` es una barra lateral con las 7 secciones; el CSS reubica los mismos elementos.
export function Layout() {
  const { persona, cambiar } = usePersonaActiva()
  const movil = useEsMovil()
  const [masAbierto, setMasAbierto] = useState(false)
  const botonMas = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  const cerrarMas = useCallback(() => { setMasAbierto(false); botonMas.current?.focus() }, [])
  useEffect(() => { setMasAbierto(false) }, [pathname])
  useEffect(() => { if (!movil) setMasAbierto(false) }, [movil])

  // "Más" se ve activo cuando la ruta es de una de las secciones que abre la hoja.
  const rutasDeMas = [...SECCIONES.filter(s => !s.movil).map(s => s.ruta), '/ajustes']
  const enMas = rutasDeMas.some(r => pathname === r || pathname.startsWith(r + '/'))

  const secciones = movil ? SECCIONES.filter(s => s.movil) : SECCIONES
  return (
    <div className="app">
      <div className="lateral">
        <header className="header">
          <Marca />
          <button type="button" className="header__persona" aria-label={`Cambiar de persona (${persona.nombre})`} onClick={cambiar}>
            <AvatarPersona persona={persona} />
          </button>
          <NavLink to="/ajustes" className="header__ajustes" aria-label="Ajustes"><Settings size={22} aria-hidden /></NavLink>
        </header>
        <nav className="nav" aria-label="Secciones">
          {secciones.map(({ ruta, etiqueta, icono: Icono }) => (
            <NavLink key={ruta} to={ruta} end={ruta === '/'} className="nav__item">
              <Icono size={24} aria-hidden />
              <span>{etiqueta}</span>
            </NavLink>
          ))}
          {movil && (
            <button ref={botonMas} type="button" className="nav__item" aria-current={enMas ? 'page' : undefined} aria-expanded={masAbierto} aria-haspopup="dialog" onClick={() => setMasAbierto(a => !a)}>
              <Ellipsis size={24} aria-hidden />
              <span>Más</span>
            </button>
          )}
        </nav>
      </div>
      {movil && masAbierto && <HojaMas onCerrar={cerrarMas} />}
      <main className="contenido">
        <Suspense fallback={<p className="aviso">Cargando…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}
