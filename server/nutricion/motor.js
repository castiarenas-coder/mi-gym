// Motor de nutrición, parte 1: objetivos de calorías y reparto por comida. Funciones puras, sin base.
import { bmr, tdee, macros, ACTIVIDADES, SEXOS } from '../calculos.js';

const KCAL_KG = 7700;
const RITMOS = [0, 0.25, 0.5];
const ORDEN = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
// Entrenar: posición del hueco en el orden de momentos (cuántos momentos quedan antes de él).
const HUECO = { manana: 1, mediodia: 2, tarde: 3, noche: 4 };
const TABLAS = {
  3: [30, 40, 30],
  4: [25, 35, 15, 25],
  5: [20, 10, 30, 15, 25],
  6: [20, 10, 30, 15, 20, 5],
};

const nro = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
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
 * Porcentaje de calorías por momento. Entrenando, la comida de antes y la de después del hueco
 * suman 5 puntos cada una; esos puntos se descuentan en partes iguales del resto (el sobrante,
 * de a un punto, sale de las primeras en el orden del día). Si falta un lado, ese ajuste se omite.
 */
export function reparto(momentos, entreno) {
  const lista = [...new Set(momentos)].filter(m => ORDEN.includes(m)).sort((a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b));
  const n = lista.length;
  const base = TABLAS[n] ?? lista.map((_, i) => Math.floor(100 / n) + (i < 100 % n ? 1 : 0));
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
      const cada = Math.floor(total / otras.length);
      const resto = total % otras.length;
      otras.forEach((i, k) => { pct[i] -= cada + (k < resto ? 1 : 0); });
    } else {
      marcadas.forEach(i => { marca[i] = null; });
    }
  }
  return lista.map((momento, i) => ({ momento, pct: pct[i], marca: marca[i] }));
}
