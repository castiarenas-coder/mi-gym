// Exportar el registro de comidas a CSV (para abrir en Excel: BOM, separador ";" y coma decimal).
import { normalizar } from '../normalizar.js';
import { ORDEN } from './motor.js';

export const NOMBRE_MOMENTO = {
  desayuno: 'Desayuno', colacion_manana: 'Colación de la mañana', almuerzo: 'Almuerzo',
  merienda: 'Merienda', cena: 'Cena', colacion_noche: 'Colación de la noche',
};
export const TIPO_ORIGEN = { plan: 'Del plan', cambio: 'Cambio', alimento: 'Alimento', propio: 'Mío', agua: 'Agua' };

const ENCABEZADO = ['fecha', 'momento', 'tipo', 'nombre', 'cantidad', 'unidad', 'gramos', 'kcal', 'proteinas_g', 'carbohidratos_g', 'grasas_g', 'agua_ml'];
const UNIDAD = { g: 'g', porcion: 'porción' };

const num = n => (n === null || n === undefined ? '' : String(n).replace('.', ','));

/** Texto seguro para una celda: neutraliza fórmulas (= + - @) y entrecomilla lo que rompería el CSV. */
function celda(valor) {
  let t = String(valor ?? '');
  if (/^[=+\-@]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
}

const indiceMomento = m => { const i = ORDEN.indexOf(m); return i < 0 ? ORDEN.length : i; };

/** `filas`: columnas de nutricion_registro más `id`. */
export function registroACsv(filas) {
  const ordenadas = [...filas].sort((a, b) =>
    (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || indiceMomento(a.momento) - indiceMomento(b.momento) || a.id - b.id);
  const lineas = ordenadas.map(f => (f.origen === 'agua'
    ? [f.fecha, '', celda(TIPO_ORIGEN.agua), '', '', '', '', '', '', '', '', num(f.ml)]
    : [f.fecha, celda(NOMBRE_MOMENTO[f.momento] ?? ''), celda(TIPO_ORIGEN[f.origen] ?? f.origen), celda(f.nombre), num(f.cantidad), UNIDAD[f.unidad] ?? '',
      num(f.gramos), num(f.kcal), num(f.prot), num(f.carb), num(f.grasa), num(f.ml)]).join(';'));
  return '﻿' + [ENCABEZADO.join(';'), ...lineas].map(l => `${l}\r\n`).join('');
}

export function nombreArchivo(nombrePersona, fecha) {
  const slug = normalizar(nombrePersona).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'persona';
  return `rumbo-fit-registro-${slug}-${fecha}.csv`;
}
