// Motor de nutrición: objetivos, reparto y candidatas. Funciones puras, sin base.
// El escalado vive en escalado.js y el plan semanal en plan.js; acá se reexportan para mantener la API.
import { bmr, tdee, macros, ACTIVIDADES, SEXOS } from '../calculos.js';
import { etiquetasReceta } from './catalogo.js';

const KCAL_KG = 7700;
const RITMOS = [0, 0.25, 0.5];
export const ORDEN = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
// Entrenar: posición del hueco en el orden de momentos (cuántos momentos quedan antes de él).
export const HUECO = { manana: 1, mediodia: 2, tarde: 3, noche: 4 };
// Tablas del spec, para los juegos de comidas estándar de cada cantidad.
const TABLAS = {
  3: [30, 40, 30],
  4: [25, 35, 15, 25],
  5: [20, 10, 30, 15, 25],
  6: [20, 10, 30, 15, 20, 5],
};
const ESTANDAR = {
  3: 'desayuno,almuerzo,cena',
  4: 'desayuno,almuerzo,merienda,cena',
  5: 'desayuno,colacion_manana,almuerzo,merienda,cena',
  6: ORDEN.join(','),
};
// Juegos a medida: pesos por tipo de comida, normalizados sobre las comidas elegidas.
const PESOS = { desayuno: 25, colacion_manana: 10, almuerzo: 35, merienda: 15, cena: 25, colacion_noche: 5 };
const PRINCIPALES = ['desayuno', 'almuerzo', 'cena'];

/** Juego de comidas válido: de 3 a 6, sin repetir, conocidas y con al menos 2 de desayuno, almuerzo y cena. */
export function momentosValidos(momentos) {
  if (!Array.isArray(momentos) || momentos.length < 3 || momentos.length > 6) return false;
  if (new Set(momentos).size !== momentos.length || momentos.some(m => !ORDEN.includes(m))) return false;
  return momentos.filter(m => PRINCIPALES.includes(m)).length >= 2;
}

// Porcentajes enteros que suman 100: piso de cada parte y los puntos que faltan, de a uno, a las de mayor
// resto (a igual resto, la primera en el orden del día).
function enteros(pesos) {
  const total = pesos.reduce((a, b) => a + b, 0);
  const crudo = pesos.map(p => (p * 100) / total);
  const base = crudo.map(Math.floor);
  const faltan = 100 - base.reduce((a, b) => a + b, 0);
  const orden = crudo.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < faltan; k++) base[orden[k][1]]++;
  return base;
}

export const nro = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pos = v => (nro(v) !== null && v > 0 ? v : null);
const datos = np => (np && np.datos) || {};

export function traducirObjetivo(o) {
  if (o === 'bajar_grasa' || o === 'bajar') return 'bajar';
  if (o === 'ganar_musculo' || o === 'subir') return 'subir';
  return 'mantener';
}

export function bloqueo(perfil, np) {
  const d = datos(np);
  const edad = nro(perfil?.edad);
  if (edad !== null && edad < 18) return { motivo: 'menor' };
  if (d.embarazo) return { motivo: 'embarazo' };
  if (d.condicion) return { motivo: 'condicion' };
  return null;
}

const avisoValido = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v));

/**
 * Lo que falta del cuestionario para armar un plan: ['cuestionario'] si no se terminó nunca ("Armar mi
 * plan" marca `completo: true`), si el aviso no está aceptado o si falta la respuesta de salud; ['embarazo']
 * si la persona es mujer y no respondió embarazo o lactancia (por ejemplo, cambió el sexo después).
 */
export function faltaCuestionario(perfil, np) {
  const d = np?.datos;
  if (!d || d.completo !== true || !avisoValido(d.aviso_aceptado) || typeof d.condicion !== 'boolean') return ['cuestionario'];
  if (perfil?.sexo === 'mujer' && typeof d.embarazo !== 'boolean') return ['embarazo'];
  return [];
}

export function faltantes(perfil, peso_kg) {
  const p = perfil || {};
  const f = [];
  if (!pos(p.altura_cm)) f.push('altura');
  if (!pos(p.edad)) f.push('edad');
  if (!SEXOS.includes(p.sexo)) f.push('sexo');
  if (!Object.hasOwn(ACTIVIDADES, p.actividad)) f.push('actividad');
  if (!pos(peso_kg)) f.push('peso');
  return f;
}

export function objetivos(perfil, peso_kg, np) {
  if (faltantes(perfil, peso_kg).length) return null;
  const d = datos(np);
  const objetivo = traducirObjetivo(d.objetivo ?? perfil.objetivo);
  const basal = bmr({ peso_kg, altura_cm: perfil.altura_cm, edad: perfil.edad, sexo: perfil.sexo });
  const mant = tdee(basal, perfil.actividad);
  if (basal === null || mant === null) return null;

  // Ritmo en kg/semana: solo 0, 0,25 o 0,5 son válidos (otro valor o ausente = 0,25; 0 = sin ajuste).
  // Tope: 1 % del peso. Mantener ignora el ritmo.
  const pedido = RITMOS.includes(d.ritmo) ? d.ritmo : 0.25;
  const ritmo = Math.min(pedido, peso_kg * 0.01);
  const ajuste = (ritmo * KCAL_KG) / 7;

  const piso = Math.max(perfil.sexo === 'hombre' ? 1500 : 1200, basal);
  let kcal = mant;
  if (objetivo === 'bajar') kcal = mant - ajuste;
  else if (objetivo === 'subir') kcal = mant + ajuste;
  kcal = Math.round(kcal);
  if (objetivo === 'subir') kcal = Math.min(kcal, mant + 500);
  kcal = Math.max(piso, kcal);

  const m = macros({ kcal, peso_kg, objetivo });
  if (!m) return null;
  return {
    kcal,
    prot: m.proteina_g,
    carb: m.carbohidratos_g,
    grasa: m.grasa_g,
    agua_ml: nro(d.agua_ml) ? d.agua_ml : Math.round(35 * peso_kg),
  };
}

/**
 * Porcentaje de calorías por momento. Los juegos estándar usan las tablas del spec; los demás, los pesos
 * por tipo (PESOS) normalizados y redondeados a enteros que suman 100. Entrenando, la comida de antes y la de después del hueco
 * suman 5 puntos cada una; esos puntos se descuentan en partes iguales del resto (el sobrante,
 * de a un punto, sale de las primeras en el orden del día). Si falta un lado, ese ajuste se omite.
 */
export function reparto(momentos, entreno) {
  const lista = [...new Set(momentos)].filter(m => ORDEN.includes(m)).sort((a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b));
  const n = lista.length;
  const base = n && ESTANDAR[n] === lista.join(',') ? TABLAS[n] : n ? enteros(lista.map(m => PESOS[m])) : [];
  const pct = [...base];
  const marca = lista.map(() => null);

  const corte = HUECO[entreno];
  if (corte !== undefined) {
    const idx = lista.map((m, i) => i);
    const antes = idx.filter(i => ORDEN.indexOf(lista[i]) < corte).pop();
    const despues = idx.find(i => ORDEN.indexOf(lista[i]) >= corte);
    const marcadas = [];
    if (antes !== undefined) { marca[antes] = 'antes'; marcadas.push(antes); }
    if (despues !== undefined) { marca[despues] = 'despues'; marcadas.push(despues); }
    const otras = idx.filter(i => !marcadas.includes(i));
    if (marcadas.length && otras.length) {
      const total = 5 * marcadas.length;
      marcadas.forEach(i => { pct[i] += 5; });
      // Partes iguales (el sobrante, de a un punto, a las primeras); ninguna comida cede más de la mitad
      // de su porcentaje: lo que no puede ceder se reparte igual entre las que todavía pueden.
      const tope = Object.fromEntries(otras.map(i => [i, Math.floor(pct[i] / 2)]));
      const quita = Object.fromEntries(otras.map(i => [i, 0]));
      let falta = total;
      while (falta > 0) {
        const abiertas = otras.filter(i => quita[i] < tope[i]);
        if (!abiertas.length) break;
        const cada = Math.floor(falta / abiertas.length);
        const resto = falta % abiertas.length;
        for (const [k, i] of abiertas.entries()) {
          const q = Math.min(cada + (k < resto ? 1 : 0), tope[i] - quita[i]);
          quita[i] += q;
          falta -= q;
        }
      }
      // Si nadie más puede ceder, los puntos que faltan se le quitan a lo sumado por entrenar.
      for (let k = marcadas.length - 1; falta > 0 && k >= 0; k--) { const q = Math.min(falta, 5); pct[marcadas[k]] -= q; falta -= q; }
      otras.forEach(i => { pct[i] -= quita[i]; });
    } else {
      marcadas.forEach(i => { marca[i] = null; });
    }
  }
  return lista.map((momento, i) => ({ momento, pct: pct[i], marca: marca[i] }));
}

// ---------------------------------------------------------------------------------------------
// Candidatas, piso y sorteo.
// ---------------------------------------------------------------------------------------------

export const AFLOJABLES = ['presupuesto', 'tiempo', 'disponibles'];
export const lista = v => (Array.isArray(v) ? v : []);

/** Piso de calorías: 1200 (mujer) o 1500 (hombre), y nunca menos que el bmr. */
export function pisoKcal(perfil, peso_kg) {
  const basal = bmr({ peso_kg, altura_cm: perfil?.altura_cm, edad: perfil?.edad, sexo: perfil?.sexo }) ?? 0;
  return Math.max(perfil?.sexo === 'hombre' ? 1500 : 1200, basal);
}

/** FNV-1a de 32 bits sobre los bytes UTF-8 del texto. Estable entre equipos y versiones de Node. */
export function hashTexto(s) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(s))) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: generador chico y determinístico; devuelve números en [0, 1). */
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Qué reglas aflojables incumple una receta (para la selección y para informar lo aflojado).
function incumple(receta, d, costo) {
  const fuera = [];
  if (nro(d.presupuesto) !== null && costo > d.presupuesto) fuera.push('presupuesto');
  if (nro(d.tiempo) !== null && receta.minutos > d.tiempo) fuera.push('tiempo');
  if (Array.isArray(d.disponibles) && receta.componentes.some(c => !d.disponibles.includes(c.alimento))) fuera.push('disponibles');
  return fuera;
}

/**
 * Recetas posibles para un momento. Restricciones, alergias, "no como" y "no me gusta" nunca se aflojan.
 * Si quedan menos de 2, se afloja presupuesto -> tiempo -> disponibles (acumulado). `aflojado` lista las
 * reglas aflojadas que de verdad incumple alguna receta devuelta.
 */
export function candidatas(momento, npDatos, catalogo) {
  const d = npDatos || {};
  const restr = lista(d.restricciones), alerg = lista(d.alergias), noComo = lista(d.no_como), noGusta = lista(d.no_me_gusta);
  const base = [];
  for (const r of catalogo.recetas.values()) {
    if (r.retirado || !lista(r.momentos).includes(momento)) continue;
    const items = r.componentes.map(c => catalogo.alimentos.get(c.alimento));
    if (items.some(a => !a || a.retirado)) continue;
    const e = etiquetasReceta(r, catalogo.alimentos);
    if (!restr.every(t => e.tags.includes(t))) continue;
    if (alerg.some(x => e.alergenos.includes(x))) continue;
    if (noComo.some(x => e.carnes.includes(x))) continue;
    if (r.componentes.some(c => noGusta.includes(c.alimento))) continue;
    base.push({ r, fuera: incumple(r, d, e.costo) });
  }
  let elegidas = [];
  for (let nivel = 0; nivel <= AFLOJABLES.length; nivel++) {
    const flojas = AFLOJABLES.slice(0, nivel);
    elegidas = base.filter(x => x.fuera.every(f => flojas.includes(f)));
    if (elegidas.length >= 2) break;
  }
  const aflojado = AFLOJABLES.filter(f => elegidas.some(x => x.fuera.includes(f)));
  return { recetas: elegidas.map(x => x.r), aflojado };
}

export { escalar, porcionTexto, complementos } from './escalado.js';
export { generarPlan } from './plan.js';
