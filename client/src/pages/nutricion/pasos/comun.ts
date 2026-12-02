import type { AlimentoCatalogo, DatosNutri, MomentoComida } from '../../../api/tipos'

export interface PropsPaso {
  datos: DatosNutri
  cambiar: (parcial: Partial<DatosNutri>) => void
}

export const AVISO = 'Este es un plan orientativo armado con reglas generales a partir de tus datos. No reemplaza la consulta con un/a nutricionista o médico/a. Si tenés una enfermedad, tomás medicación o tenés dudas, consultá con un profesional.'
export const BLOQUEO = 'Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a'

export const MOMENTOS: { valor: MomentoComida; texto: string }[] = [
  { valor: 'desayuno', texto: 'Desayuno' },
  { valor: 'colacion_manana', texto: 'Colación de la mañana' },
  { valor: 'almuerzo', texto: 'Almuerzo' },
  { valor: 'merienda', texto: 'Merienda' },
  { valor: 'cena', texto: 'Cena' },
  { valor: 'colacion_noche', texto: 'Colación de la noche' },
]
export const MOMENTOS_DEFECTO: MomentoComida[] = ['desayuno', 'almuerzo', 'merienda', 'cena']

export const NOMBRE_GRUPO: Record<string, string> = {
  cereales: 'Cereales', legumbres: 'Legumbres', verduras: 'Verduras', frutas: 'Frutas', lacteos: 'Lácteos', carnes: 'Carnes',
  huevos: 'Huevos', aceites: 'Aceites', frutos_secos: 'Frutos secos', azucares: 'Azúcares', bebidas: 'Bebidas',
}

/** Alimento con proteína: de un grupo proteico o con 10 g o más cada 100 g. */
export const tieneProteina = (a: AlimentoCatalogo) => ['carnes', 'huevos', 'legumbres', 'lacteos'].includes(a.grupo) || a.por100.prot >= 10

/** Comidas válidas: de 3 a 6 y con al menos 2 entre desayuno, almuerzo y cena. */
export const momentosValidos = (m: MomentoComida[]) =>
  m.length >= 3 && m.length <= 6 && (['desayuno', 'almuerzo', 'cena'] as MomentoComida[]).filter(x => m.includes(x)).length >= 2

/** Agrega o saca un valor de una lista. */
export function alternar<T>(lista: T[], v: T): T[] {
  return lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v]
}
