// Registro de comidas: cálculo de valores. Funciones puras, sin base. Los valores se copian al registrar
// y después se reescalan en proporción a lo guardado (nunca se relee el catálogo ni el alimento libre).
import { escalar } from './motor.js';

const r1 = v => Math.round(v * 10) / 10;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Topes por registro: más que esto es casi seguro un error de tipeo. */
export const MAX_G = 3000;
export const MAX_PORCIONES = 20;

function validar(cantidad, unidad) {
  if (typeof cantidad !== 'number' || !Number.isFinite(cantidad) || !(cantidad > 0)) throw new Error('Cantidad inválida');
  if (unidad !== 'g' && unidad !== 'porcion') throw new Error('Unidad inválida');
  if (unidad === 'g' && cantidad > MAX_G) throw new Error(`La cantidad no puede pasar de ${MAX_G} g`);
  if (unidad === 'porcion' && cantidad > MAX_PORCIONES) throw new Error(`La cantidad no puede pasar de ${MAX_PORCIONES} porciones`);
}

export const uidPlan = (uidPersona, fecha, momento) => `pm|${uidPersona}|${fecha}|${momento}`;

/** Alimento del catálogo: cantidad en gramos o en porciones (`porcion.g`). */
export function valoresAlimento(alimento, cantidad, unidad) {
  validar(cantidad, unidad);
  const gramos = unidad === 'porcion' ? cantidad * alimento.porcion.g : cantidad;
  const p = alimento.por100;
  const f = gramos / 100;
  return { nombre: alimento.nombre, gramos: r1(gramos), kcal: r1(num(p.kcal) * f), prot: r1(num(p.prot) * f), carb: r1(num(p.carb) * f), grasa: r1(num(p.grasa) * f) };
}

/** Alimento libre: sus valores son por porción. En gramos solo si tiene `porcion_g`. */
export function valoresPropio(propio, cantidad, unidad) {
  validar(cantidad, unidad);
  const pg = num(propio.porcion_g) > 0 ? propio.porcion_g : null;
  if (unidad === 'g' && pg === null) throw new Error('Ese alimento no tiene gramos por porción');
  const porciones = unidad === 'g' ? cantidad / pg : cantidad;
  const gramos = unidad === 'g' ? cantidad : pg === null ? null : r1(pg * cantidad);
  return {
    nombre: propio.nombre, gramos,
    kcal: r1(num(propio.kcal) * porciones), prot: r1(num(propio.prot) * porciones),
    carb: r1(num(propio.carb) * porciones), grasa: r1(num(propio.grasa) * porciones),
  };
}

/** Comida guardada del plan. */
export const valoresComidaPlan = c => ({ nombre: c.nombre, kcal: num(c.kcal), prot: num(c.prot), carb: num(c.carb), grasa: num(c.grasa) });

/**
 * Receta de cambio escalada con `escalar` a las kcal de la comida del plan. `protMeta` (opcional) es la
 * proteína de esa comida; si falta, el escalado apunta solo a las kcal (protMeta = 0).
 */
export function valoresCambio(receta, kcalMeta, catalogo, protMeta = 0) {
  const e = escalar(receta, kcalMeta, protMeta, catalogo);
  return { nombre: receta.nombre, kcal: e.kcal, prot: e.prot, carb: e.carb, grasa: e.grasa, items: e.items };
}

/** Nueva cantidad/unidad en proporción a los valores guardados; si cambia la unidad pasa por `gramos`. */
export function reescalar(registro, cantidadNueva, unidadNueva) {
  validar(cantidadNueva, unidadNueva);
  const { cantidad, unidad, gramos } = registro;
  if (!(typeof cantidad === 'number' && cantidad > 0)) throw new Error('Cantidad inválida');
  let factor, gramosNuevos;
  if (unidadNueva === unidad) {
    factor = cantidadNueva / cantidad;
    gramosNuevos = gramos == null ? null : r1(gramos * factor);
  } else {
    if (!(num(gramos) > 0)) throw new Error('Ese registro no tiene gramos para cambiar la unidad');
    if (unidadNueva === 'g') {
      gramosNuevos = cantidadNueva;
    } else {
      // g -> porción: el registro no guarda el tamaño de la porción, no se puede inferir.
      throw new Error('Ese registro no tiene porción para cambiar la unidad');
    }
    factor = gramosNuevos / gramos;
  }
  return {
    cantidad: cantidadNueva, unidad: unidadNueva, gramos: gramosNuevos,
    kcal: r1(registro.kcal * factor), prot: r1(registro.prot * factor), carb: r1(registro.carb * factor), grasa: r1(registro.grasa * factor),
  };
}

export function totales(registros) {
  const t = { kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 0 };
  for (const r of registros) {
    if (r.origen === 'agua') { t.ml += num(r.ml); continue; }
    t.kcal += num(r.kcal); t.prot += num(r.prot); t.carb += num(r.carb); t.grasa += num(r.grasa);
  }
  return { kcal: r1(t.kcal), prot: r1(t.prot), carb: r1(t.carb), grasa: r1(t.grasa), ml: t.ml };
}
