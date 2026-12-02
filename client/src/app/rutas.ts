import { Home, Dumbbell, ClipboardList, Play, Apple, Footprints, TrendingUp, type LucideIcon } from 'lucide-react'

/** `movil`: en el celular va en la barra de abajo; las demás quedan en la hoja "Más". En la PC se ven todas. */
export interface Seccion { ruta: string; etiqueta: string; titulo: string; icono: LucideIcon; movil: boolean }

export const SECCIONES: Seccion[] = [
  { ruta: '/', etiqueta: 'Inicio', titulo: 'Inicio', icono: Home, movil: true },
  { ruta: '/ejercicios', etiqueta: 'Ejercicios', titulo: 'Ejercicios', icono: Dumbbell, movil: false },
  { ruta: '/rutinas', etiqueta: 'Rutinas', titulo: 'Rutinas', icono: ClipboardList, movil: false },
  { ruta: '/entrenar', etiqueta: 'Entrenar', titulo: 'Entrenar', icono: Play, movil: true },
  { ruta: '/nutricion', etiqueta: 'Nutrición', titulo: 'Nutrición', icono: Apple, movil: true },
  { ruta: '/correr', etiqueta: 'Correr', titulo: 'Correr', icono: Footprints, movil: false },
  { ruta: '/progreso', etiqueta: 'Progreso', titulo: 'Progreso', icono: TrendingUp, movil: true },
]
