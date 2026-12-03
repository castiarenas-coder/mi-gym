// Historial semanal del registro de comidas: arma, para cada semana, los 7 días con sus totales, la meta y el promedio.
// Función pura: la ruta le pasa las filas ya leídas y una función que dice qué meta corresponde a cada semana.
import { inicioDeSemana, sumarDias } from '../calculos.js';
import { totales } from './registro.js';

const r1 = v => Math.round(v * 10) / 10;

function armarDia(fecha, hoy, filas) {
  if (fecha > hoy) return { fecha, kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 0, anotado: false, futuro: true };
  return { fecha, ...totales(filas), anotado: filas.some(r => r.origen !== 'agua'), futuro: false };
}

/**
 * @param {{ hoy: string, semanas: number, registros: Array<{fecha, origen, kcal, prot, carb, grasa, ml}>,
 *           metaDe: (semana: string) => ({ kcal: number, prot: number } | null) }} entrada
 * @returns {{ semanas: Array }} de la semana actual (índice 0) a la más vieja.
 */
export function armarHistorial({ hoy, semanas, registros, metaDe }) {
  const porFecha = new Map();
  for (const r of registros) {
    if (!porFecha.has(r.fecha)) porFecha.set(r.fecha, []);
    porFecha.get(r.fecha).push(r);
  }
  const lunes = inicioDeSemana(hoy);
  const salida = [];
  for (let i = 0; i < semanas; i++) {
    const semana = sumarDias(lunes, -7 * i);
    const dias = Array.from({ length: 7 }, (_, d) => {
      const fecha = sumarDias(semana, d);
      return armarDia(fecha, hoy, porFecha.get(fecha) ?? []);
    });
    const anotados = dias.filter(d => d.anotado);
    const promedio = anotados.length
      ? { kcal: Math.round(anotados.reduce((a, d) => a + d.kcal, 0) / anotados.length), prot: r1(anotados.reduce((a, d) => a + d.prot, 0) / anotados.length) }
      : null;
    salida.push({ semana, meta: metaDe(semana), dias, dias_anotados: anotados.length, dias_pasados: dias.filter(d => !d.futuro).length, promedio });
  }
  return { semanas: salida };
}
