import { lazy } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './app/Layout'
import { ProveedorPersona } from './app/PersonaContext'
import { SECCIONES } from './app/rutas'
import { Entrenar } from './pages/Entrenar'
import { Inicio } from './pages/Inicio'
import { Proximamente } from './pages/Proximamente'

// Las páginas que no son de todos los días se bajan recién cuando se abren.
const Ajustes = lazy(() => import('./pages/Ajustes').then(m => ({ default: m.Ajustes })))
const AdminClases = lazy(() => import('./pages/AdminClases').then(m => ({ default: m.AdminClases })))
const Clase = lazy(() => import('./pages/Clase').then(m => ({ default: m.Clase })))
const Correr = lazy(() => import('./pages/Correr').then(m => ({ default: m.Correr })))
const CarreraDetalle = lazy(() => import('./pages/correr/CarreraDetalle').then(m => ({ default: m.CarreraDetalle })))
const CarreraEnCurso = lazy(() => import('./pages/correr/CarreraEnCurso').then(m => ({ default: m.CarreraEnCurso })))
const HistorialCarreras = lazy(() => import('./pages/correr/HistorialCarreras').then(m => ({ default: m.HistorialCarreras })))
const Ejercicio = lazy(() => import('./pages/Ejercicio').then(m => ({ default: m.Ejercicio })))
const Ejercicios = lazy(() => import('./pages/Ejercicios').then(m => ({ default: m.Ejercicios })))
const Nutricion = lazy(() => import('./pages/nutricion/Nutricion').then(m => ({ default: m.Nutricion })))
const Semana = lazy(() => import('./pages/nutricion/Semana').then(m => ({ default: m.Semana })))
const Compras = lazy(() => import('./pages/nutricion/Compras').then(m => ({ default: m.Compras })))
const HistorialNutri = lazy(() => import('./pages/nutricion/Historial').then(m => ({ default: m.Historial })))
const Comida = lazy(() => import('./pages/nutricion/Comida').then(m => ({ default: m.Comida })))
const Creditos = lazy(() => import('./pages/nutricion/Creditos').then(m => ({ default: m.Creditos })))
const Cuestionario = lazy(() => import('./pages/nutricion/Cuestionario').then(m => ({ default: m.Cuestionario })))
const Registrar = lazy(() => import('./pages/nutricion/Registrar').then(m => ({ default: m.Registrar })))
const MisAlimentos = lazy(() => import('./pages/nutricion/MisAlimentos').then(m => ({ default: m.MisAlimentos })))
const Progreso = lazy(() => import('./pages/Progreso').then(m => ({ default: m.Progreso })))
const Rutina = lazy(() => import('./pages/Rutina').then(m => ({ default: m.Rutina })))
const Rutinas = lazy(() => import('./pages/Rutinas').then(m => ({ default: m.Rutinas })))
const Historial = lazy(() => import('./pages/Historial').then(m => ({ default: m.Historial })))
const HistorialDetalle = lazy(() => import('./pages/Historial').then(m => ({ default: m.HistorialDetalle })))

const PROXIMAS = SECCIONES.filter(s => !['/', '/ejercicios', '/rutinas', '/entrenar', '/correr', '/progreso', '/nutricion'].includes(s.ruta))

export function App() {
  return (
    <ProveedorPersona>
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Inicio />} />
        <Route path="/ejercicios" element={<Ejercicios />} />
        <Route path="/ejercicios/:id" element={<Ejercicio />} />
        <Route path="/rutinas" element={<Rutinas />} />
        <Route path="/rutinas/:id" element={<Rutina />} />
        <Route path="/entrenar" element={<Entrenar />} />
        <Route path="/clase/:origen/:id" element={<Clase />} />
        <Route path="/clases/editar" element={<AdminClases />} />
        <Route path="/correr" element={<Correr />} />
        <Route path="/correr/en-curso" element={<CarreraEnCurso />} />
        <Route path="/correr/historial" element={<HistorialCarreras />} />
        <Route path="/correr/:id" element={<CarreraDetalle />} />
        <Route path="/nutricion" element={<Nutricion />} />
        <Route path="/nutricion/cuestionario" element={<Cuestionario />} />
        <Route path="/nutricion/semana" element={<Semana />} />
        <Route path="/nutricion/comida/:semana/:fecha/:momento" element={<Comida />} />
        <Route path="/nutricion/compras" element={<Compras />} />
        <Route path="/nutricion/historial" element={<HistorialNutri />} />
        <Route path="/nutricion/registrar" element={<Registrar />} />
        <Route path="/nutricion/mis-alimentos" element={<MisAlimentos />} />
        <Route path="/ajustes/creditos-fotos" element={<Creditos />} />
        <Route path="/progreso" element={<Progreso />} />
        <Route path="/ajustes" element={<Ajustes />} />
        <Route path="/historial" element={<Historial />} />
        <Route path="/historial/:id" element={<HistorialDetalle />} />
        {PROXIMAS.map(({ ruta, titulo, icono }) => (
          <Route key={ruta} path={ruta} element={<Proximamente titulo={titulo} icono={icono} />} />
        ))}
        <Route path="*" element={<Proximamente titulo="No encontramos esa página" icono={SECCIONES[0].icono} />} />
      </Route>
    </Routes>
    </ProveedorPersona>
  )
}
