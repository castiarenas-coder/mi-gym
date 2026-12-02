// Motor de nutrición: objetivos, reparto, candidatas, escalado y plan semanal. Funciones puras, sin base.
import { bmr, tdee, macros, ACTIVIDADES, SEXOS } from '../calculos.js';
import { etiquetasReceta } from './catalogo.js';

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

// ---------------------------------------------------------------------------------------------
// Motor, parte 2: candidatas, sorteo, escalado y plan semanal.
// ---------------------------------------------------------------------------------------------

const AFLOJABLES = ['presupuesto', 'tiempo', 'disponibles'];
const MOMENTOS_DEFECTO = ['desayuno', 'almuerzo', 'merienda', 'cena'];
const NOMBRE_MOMENTO = {
  desayuno: 'el desayuno', colacion_manana: 'la colación de la mañana', almuerzo: 'el almuerzo',
  merienda: 'la merienda', cena: 'la cena', colacion_noche: 'la colación de la noche',
};
const TOL_COMIDA = 0.10;
const TOL_DIA = 0.05;
const PISO_PROT = 0.90;
const BANDA_KCAL = 0.025; // el escalado agrupa el error de kcal en bandas de 2,5 % (mínimo BANDA_MIN kcal) y desempata por proteína
const BANDA_MIN = 15;
const anchoBanda = kcalMeta => Math.max(kcalMeta * BANDA_KCAL, BANDA_MIN);
const lista = v => (Array.isArray(v) ? v : []);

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

const PLURAL_CORTE = new Set(['en', 'de', 'con']);
function pluralizar(frase) {
  let corte = false;
  return frase.split(' ').map(p => {
    if (corte || PLURAL_CORTE.has(p)) { corte = true; return p; }
    if (/[aeiou]$/i.test(p)) return `${p}s`;
    if (/ón$/.test(p)) return `${p.slice(0, -2)}ones`;
    if (/[dlnr]$/i.test(p)) return `${p}es`;
    return p;
  }).join(' ');
}

/** Porción casera: g / porcion.g (por la cantidad del texto) redondeado a ½. Bajo ½, los gramos. */
export function porcionTexto(g, porcion) {
  const texto = String(porcion?.texto ?? '');
  const m = /^\s*(\d+)(?:\/(\d+))?\s+(.+)$/.exec(texto);
  const cant = m ? Number(m[1]) / (m[2] ? Number(m[2]) : 1) : 1;
  const unidad = m ? m[3] : texto;
  const crudo = (g / porcion.g) * cant;
  if (!(crudo >= 0.5)) return `${g} g`;
  const n = Math.round(crudo * 2) / 2;
  const entero = Math.floor(n);
  const num = `${entero > 0 ? entero : ''}${n - entero === 0.5 ? '½' : ''}`;
  return `${num} ${n >= 2 ? pluralizar(unidad) : unidad}`;
}

const r1 = v => Math.round(v * 10) / 10;
function gramos(c, factor, paso) {
  const lim = Math.min(c.max_g, Math.max(c.min_g, c.g_base * factor));
  let g = Math.round(lim / paso) * paso;
  if (g > c.max_g) g -= paso;
  if (g < c.min_g) g += paso;
  if (g > c.max_g || g <= 0) g = lim; // rango más chico que un paso: queda el valor acotado
  return g;
}
function aporte(a, g) {
  const p = a.por100;
  return { kcal: (p.kcal * g) / 100, prot: (p.prot * g) / 100, carb: (p.carb * g) / 100, grasa: (p.grasa * g) / 100 };
}

const FACTORES = Array.from({ length: 16 }, (_, i) => (5 + i) / 10); // 0,5 .. 2,0 con paso 0,1
const ROLES_ESCALA = ['proteina', 'carbo', 'grasa'];

// Opciones por rol: para cada factor de la grilla, los gramos de sus componentes y su aporte.
// Los factores que dan los mismos gramos (por los topes o el redondeo) se descartan: poda la grilla 3-D.
function opcionesRol(receta, rol, catalogo) {
  const comps = receta.componentes.filter(c => c.rol === rol);
  if (!comps.length) return null;
  const vistas = new Set();
  const out = [];
  for (const f of FACTORES) {
    const gs = comps.map(c => gramos(c, f, catalogo.alimentos.get(c.alimento).paso_g));
    const clave = gs.join(',');
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const t = { kcal: 0, prot: 0, gs };
    comps.forEach((c, i) => {
      const x = aporte(catalogo.alimentos.get(c.alimento), gs[i]);
      t.kcal += x.kcal; t.prot += x.prot;
    });
    out.push(t);
  }
  return { comps, out };
}

// Opciones de una receta, calculadas una vez: aporte de los `libre` y todas las combinaciones de la
// grilla (rol × factor), ordenadas por kcal. Cada combinación guarda su número de orden en la grilla
// (`n`) para desempatar igual que si se recorriera la grilla de punta a punta.
const cacheOpciones = new WeakMap();
function opcionesReceta(receta, catalogo) {
  let porCat = cacheOpciones.get(catalogo.alimentos);
  if (!porCat) { porCat = new WeakMap(); cacheOpciones.set(catalogo.alimentos, porCat); }
  let o = porCat.get(receta);
  if (!o) {
    let kL = 0, pL = 0;
    for (const c of receta.componentes.filter(x => x.rol === 'libre')) {
      const x = aporte(catalogo.alimentos.get(c.alimento), c.g_base);
      kL += x.kcal; pL += x.prot;
    }
    const roles = ROLES_ESCALA.map(r => opcionesRol(receta, r, catalogo)).filter(Boolean);
    const combos = [];
    const idx = roles.map(() => 0);
    const recorrer = (i, k, p) => {
      if (i === roles.length) { combos.push({ k, p, idx: [...idx], n: combos.length }); return; }
      for (let j = 0; j < roles[i].out.length; j++) {
        idx[i] = j;
        recorrer(i + 1, k + roles[i].out[j].kcal, p + roles[i].out[j].prot);
      }
    };
    recorrer(0, kL, pL);
    combos.sort((a, b) => a.k - b.k || a.n - b.n);
    o = { roles, combos };
    porCat.set(receta, o);
  }
  return o;
}

/**
 * Mejor combinación de la grilla para una meta: la de menor error de kcal medido en bandas de 2,5 %;
 * dentro de la banda, la de menor falta de proteína (en gramos enteros); después la de menor error
 * exacto de kcal; y a igualdad, la primera de la grilla. Como las combinaciones están ordenadas por
 * kcal, solo se recorre la ventana de la mejor banda alrededor de la meta (búsqueda binaria).
 */
function mejorCombo(o, kcalMeta, protMeta) {
  const L = o.combos;
  const meta = Math.max(kcalMeta, 1);
  const ancho = anchoBanda(meta);
  const banda = c => Math.floor(Math.abs(c.k - kcalMeta) / ancho);
  let lo = 0, hi = L.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (L[m].k < kcalMeta) lo = m + 1; else hi = m; }
  let b = Infinity;
  if (lo < L.length) b = banda(L[lo]);
  if (lo > 0) b = Math.min(b, banda(L[lo - 1]));
  let mejor = null, mf = 0, me = 0;
  const ver = c => {
    if (banda(c) !== b) return;
    const err = Math.abs(c.k - kcalMeta);
    const falta = Math.round(Math.max(0, protMeta - c.p));
    if (!mejor || falta < mf || (falta === mf && (err < me || (err === me && c.n < mejor.n)))) { mejor = c; mf = falta; me = err; }
  };
  for (let i = lo - 1; i >= 0 && banda(L[i]) <= b; i--) ver(L[i]);
  for (let i = lo; i < L.length && banda(L[i]) <= b; i++) ver(L[i]);
  return mejor;
}

const itemDe = (a, g, extra) => {
  const x = aporte(a, g);
  return { alimento_id: a.id, nombre: a.nombre, g, porcion_texto: porcionTexto(g, a.porcion), kcal: Math.round(x.kcal), prot: r1(x.prot), carb: r1(x.carb), grasa: r1(x.grasa), ...extra };
};

// Arma los ítems y los totales de una receta con una combinación de la grilla (y un complemento opcional).
function armar(receta, combo, catalogo, comp) {
  const { roles } = opcionesReceta(receta, catalogo);
  const gPorComp = new Map();
  roles.forEach((r, i) => r.comps.forEach((c, k) => gPorComp.set(c, r.out[combo.idx[i]].gs[k])));
  const partes = receta.componentes.map(c => [catalogo.alimentos.get(c.alimento), c.rol === 'libre' ? c.g_base : gPorComp.get(c), {}]);
  if (comp) partes.push([comp.a, comp.g, { complemento: true }]);
  const tot = { kcal: 0, prot: 0, carb: 0, grasa: 0 };
  const items = partes.map(([a, g, extra]) => {
    const x = aporte(a, g);
    tot.kcal += x.kcal; tot.prot += x.prot; tot.carb += x.carb; tot.grasa += x.grasa;
    return itemDe(a, g, extra);
  });
  return { items, kcal: Math.round(tot.kcal), prot: r1(tot.prot), carb: r1(tot.carb), grasa: r1(tot.grasa) };
}

/**
 * Escala una receta hacia una meta de kcal y proteína. Grilla de factores por rol (0,5–2,0, paso 0,1,
 * acotada a min_g..max_g y redondeada a paso_g; `libre` fijo en g_base), elegida con `mejorCombo`.
 */
export function escalar(receta, kcalMeta, protMeta, catalogo) {
  return armar(receta, mejorCombo(opcionesReceta(receta, catalogo), kcalMeta, protMeta), catalogo);
}

const cumpleKcal = (e, kcal) => Math.abs(e.kcal - kcal) <= TOL_COMIDA * kcal;
const cumple = (e, kcal, prot) => cumpleKcal(e, kcal) && e.prot >= PISO_PROT * prot;
const MAX_MEDIAS = 6; // un complemento va de ½ a 3 porciones, en medias porciones

// Clave para comparar resultados de una comida: cumple o no, banda de kcal, falta de proteína, error.
function claveComida(k, p, kcalMeta, protMeta) {
  const err = Math.abs(k - kcalMeta);
  const ok = err <= TOL_COMIDA * kcalMeta && p >= PISO_PROT * protMeta ? 0 : 1;
  // Dentro de ±5 % de kcal manda la proteína; más lejos, la banda de kcal.
  const banda = err <= TOL_DIA * kcalMeta ? 0 : 1 + Math.floor(err / anchoBanda(Math.max(kcalMeta, 1)));
  return [ok, banda, Math.round(Math.max(0, protMeta - p)), err];
}
const menor = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

/**
 * Complementos posibles para la persona: alimentos con `complemento: true`, no retirados, que cumplen
 * restricciones, alergias, "no como" y "no me gusta". Se usan los tildados como disponibles; si quedan
 * menos de 2, se afloja disponibles (como en las candidatas).
 */
export function complementos(npDatos, catalogo, { todos = false } = {}) {
  const d = npDatos || {};
  const restr = lista(d.restricciones), alerg = lista(d.alergias), noComo = lista(d.no_como), noGusta = lista(d.no_me_gusta);
  const base = [...catalogo.alimentos.values()].filter(a => a.complemento === true && !a.retirado
    && restr.every(t => a.tags.includes(t)) && !alerg.some(x => a.alergenos.includes(x))
    && !noComo.includes(a.carne) && !noGusta.includes(a.id));
  if (todos || !Array.isArray(d.disponibles)) return base;
  const disp = base.filter(a => d.disponibles.includes(a.id));
  return disp.length >= 2 ? disp : base;
}

/**
 * Escala la receta y, si no llega a ±10 % de kcal y al 90 % de la proteína, prueba sumarle UN
 * complemento: recorre los complementos en el orden del catálogo y de ½ a 3 porciones, reescalando la
 * receta para la meta que queda, y se queda con el mejor según `claveComida` (cuando falta proteína,
 * ganan los más proteicos). Si ninguno mejora, la receta queda sola.
 */
function escalarComida(receta, kcalMeta, protMeta, ctx) {
  const { catalogo, comps } = ctx;
  const medias = ctx.medias ?? MAX_MEDIAS;
  const o = opcionesReceta(receta, catalogo);
  const sola = mejorCombo(o, kcalMeta, protMeta);
  let mejor = { clave: claveComida(sola.k, sola.p, kcalMeta, protMeta), combo: sola, comp: null };
  if (mejor.clave[0] === 0 || !comps.length) return armar(receta, sola, catalogo);
  const enReceta = new Set(receta.componentes.map(c => c.alimento));
  for (const a of comps) {
    if (enReceta.has(a.id)) continue;
    for (let m = 1; m <= medias; m++) {
      const g = (m * a.porcion.g) / 2;
      const x = aporte(a, g);
      if (x.kcal > kcalMeta) break;
      const combo = mejorCombo(o, kcalMeta - x.kcal, protMeta - x.prot);
      const clave = claveComida(combo.k + x.kcal, combo.p + x.prot, kcalMeta, protMeta);
      if (menor(clave, mejor.clave)) mejor = { clave, combo, comp: { a, g } };
    }
  }
  return armar(receta, mejor.combo, catalogo, mejor.comp);
}

function sumarDias(iso, n) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function barajar(arr, rnd) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Elige y escala la receta de un momento. El sorteo baraja las candidatas; se descartan la del día
 * anterior (si hay al menos 2) y las ya usadas 2 veces (si no alcanza, se permite una 3.ª con marca
 * `repetida` y, como último recurso, cualquiera). Primero se prueban las que no dejan sin recetas
 * suficientes a otro momento de la semana (`seguro`) y que no se repiten en el mismo día. Entre las permitidas: la primera que cumple ±10 %
 * de kcal y el 90 % de proteína sola; si ninguna, la primera que cumple con un complemento; si no, la
 * mejor según `claveComida`.
 */
function elegirComida(cands, ayer, usos, meta, rnd, ctx, seguro = () => true, hoy = new Set()) {
  const orden = barajar(cands, rnd);
  const sinAyer = cands.length >= 2 ? orden.filter(r => r.id !== ayer) : orden;
  const tandas = [
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2 && seguro(r) && !hoy.has(r.id)),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2 && seguro(r)),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 3),
    sinAyer,
  ];
  for (const t of tandas) {
    if (!t.length) continue;
    const solas = t.map(r => ({ r, e: escalar(r, meta.kcal, meta.prot, ctx.catalogo) }));
    let ok = solas.find(x => cumple(x.e, meta.kcal, meta.prot));
    if (!ok) {
      let mejor = null, mc = null;
      for (const r of t) {
        const e = escalarComida(r, meta.kcal, meta.prot, ctx);
        const c = claveComida(e.kcal, e.prot, meta.kcal, meta.prot);
        if (!mejor || menor(c, mc)) { mejor = { r, e }; mc = c; }
        if (c[0] === 0) break;
      }
      ok = mejor;
    }
    return { ...ok, repetida: (usos.get(ok.r.id) || 0) >= 2 };
  }
  return null;
}

const totalDia = comidas => comidas.reduce((t, c) => ({ kcal: t.kcal + c.kcal, prot: t.prot + c.prot, carb: t.carb + c.carb, grasa: t.grasa + c.grasa }), { kcal: 0, prot: 0, carb: 0, grasa: 0 });

/** Rango de kcal que alcanza una receta sola en la grilla (mínimo y máximo). */
function rangoReceta(receta, catalogo) {
  const { combos } = opcionesReceta(receta, catalogo);
  return { min: combos[0].k, max: combos[combos.length - 1].k };
}

const diaFuera = (t, obj, piso) => ({
  kcal: Math.abs(t.kcal - obj.kcal) > TOL_DIA * obj.kcal || t.kcal < piso,
  prot: t.prot < PISO_PROT * obj.prot,
});

/**
 * Corrección del día con las recetas ya elegidas (hasta 4 vueltas). Si el total se va de ±5 %, o queda
 * bajo el piso, la diferencia se reparte entre las comidas según cuánto margen le queda a cada una
 * (hasta su máximo o su mínimo en la grilla; con complementos posibles, se suma medio objetivo de la
 * comida de margen). Si falta proteína, se sube la meta de proteína de todas.
 */
function ajustarDia(elegidas, obj, piso, ctx) {
  if (!elegidas.length) return;
  let metaK = obj.kcal;
  let fP = 1;
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    const t = totalDia(elegidas.map(x => x.e));
    const { kcal: malKcal, prot: malProt } = diaFuera(t, obj, piso);
    if (!malKcal && !malProt) return;
    // Bajo el piso se apunta un 2 % arriba de él (y un punto más por vuelta), por el redondeo del escalado.
    if (t.kcal < piso) metaK = Math.max(metaK, piso * (1.02 + 0.01 * vuelta));
    const dif = malKcal ? metaK - t.kcal : 0;
    const margen = elegidas.map(x => {
      const r = rangoReceta(x.r, ctx.catalogo);
      const extra = ctx.comps.length ? x.meta.kcal / 2 : 0;
      return Math.max(0, dif > 0 ? r.max + extra - x.e.kcal : x.e.kcal - r.min);
    });
    const suma = margen.reduce((a, b) => a + b, 0);
    const metas = elegidas.map((x, k) => x.e.kcal + (suma > 0 ? (dif * margen[k]) / suma : 0));
    if (malProt) {
      fP *= obj.prot / Math.max(t.prot, 1);
      // Falta proteína: las comidas menos proteicas que el día ceden hasta un 15 % de sus kcal (sin bajar
      // de su mínimo) a las más proteicas, que con el complemento pueden sumar proteína.
      const dens = obj.prot / obj.kcal;
      const fuertes = elegidas.map(x => x.e.prot / Math.max(x.e.kcal, 1) >= dens);
      if (fuertes.some(Boolean) && !fuertes.every(Boolean)) {
        let libre = 0;
        elegidas.forEach((x, k) => {
          if (fuertes[k]) return;
          const nueva = Math.max(rangoReceta(x.r, ctx.catalogo).min, metas[k] * 0.85);
          libre += Math.max(0, metas[k] - nueva);
          metas[k] = Math.min(metas[k], nueva);
        });
        const base = elegidas.reduce((a, x, k) => a + (fuertes[k] ? metas[k] : 0), 0);
        elegidas.forEach((x, k) => { if (fuertes[k]) metas[k] += (libre * metas[k]) / base; });
      }
    }
    elegidas.forEach((x, k) => { x.e = escalarComida(x.r, metas[k], x.meta.prot * fP, ctx); });
  }
}

/**
 * Si después del ajuste el día sigue fuera (kcal o proteína), prueba cambiar recetas: recorre las
 * comidas de la más floja a la más fuerte en lo que falta y, entre las candidatas permitidas (no la del
 * día anterior, menos de 2 usos), toma la que más aporta (más proteína dentro de ±10 % de las kcal de
 * esa comida, o más kcal alcanzables si falta energía). Cada cambio vuelve a ajustar el día.
 */
function cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, ctx }) {
  let mal = diaFuera(totalDia(elegidas.map(x => x.e)), obj, piso);
  if (!mal.kcal && !mal.prot) return;
  const porProt = mal.prot;
  const fuerza = x => (porProt ? x.e.prot / Math.max(x.meta.prot, 1) : rangoReceta(x.r, ctx.catalogo).max / Math.max(x.meta.kcal, 1));
  const orden = [...elegidas].sort((a, b) => fuerza(a) - fuerza(b));
  for (const x of orden) {
    const m = x.meta.momento;
    const permitidas = cands[m].filter(r => r.id !== x.r.id && (cands[m].length < 2 || r.id !== antes[m]) && (usos.get(r.id) || 0) < 2);
    let mejor = null;
    for (const r of permitidas) {
      if (porProt) {
        const e = escalarComida(r, x.e.kcal, x.meta.prot, ctx);
        if (Math.abs(e.kcal - x.e.kcal) <= TOL_COMIDA * x.e.kcal && e.prot > x.e.prot + 1 && (!mejor || e.prot > mejor.e.prot)) mejor = { r, e };
      } else {
        const cap = rangoReceta(r, ctx.catalogo).max;
        if (cap > rangoReceta(x.r, ctx.catalogo).max && (!mejor || cap > mejor.cap)) mejor = { r, cap };
      }
    }
    if (!mejor) continue;
    usos.set(x.r.id, usos.get(x.r.id) - 1);
    usos.set(mejor.r.id, (usos.get(mejor.r.id) || 0) + 1);
    ayer[m] = mejor.r.id;
    x.r = mejor.r;
    x.e = mejor.e ?? escalarComida(mejor.r, x.e.kcal, x.meta.prot, ctx);
    x.repetida = false;
    ajustarDia(elegidas, obj, piso, ctx);
    mal = diaFuera(totalDia(elegidas.map(y => y.e)), obj, piso);
    if (!mal.kcal && !mal.prot) return;
  }
}

/**
 * Arma el plan de la semana. Devuelve `{bloqueado}` o `{faltan}` si corresponde. El sorteo usa
 * mulberry32(FNV-1a(uidPersona + semana + semilla)), concatenados como texto, y consume números en
 * orden fijo: día por día, momento por momento. La meta del día es la suma de las metas de sus
 * comidas (= objetivos.kcal: los momentos sin candidatas ceden su parte a los demás). Un día que,
 * aun así, queda bajo el piso sale `aproximado` y con `tope: true`.
 */
export function generarPlan({ perfil, peso_kg, np, catalogo, uidPersona, semana, semilla }) {
  const b = bloqueo(perfil, np);
  if (b) return { bloqueado: b };
  const f = faltantes(perfil, peso_kg);
  if (!np || !np.datos) f.push('cuestionario');
  if (f.length) return { faltan: f };
  const obj = objetivos(perfil, peso_kg, np);
  if (!obj) return { faltan: ['perfil'] };
  const d = np.datos;
  const piso = pisoKcal(perfil, peso_kg);

  const pedidos = lista(d.momentos).filter(m => ORDEN.includes(m));
  const momentos = [...new Set(pedidos.length ? pedidos : MOMENTOS_DEFECTO)].sort((x, y) => ORDEN.indexOf(x) - ORDEN.indexOf(y));
  const cands = {};
  const aflojado = new Set();
  const avisos = [];
  for (const m of momentos) {
    const c = candidatas(m, d, catalogo);
    cands[m] = c.recetas;
    c.aflojado.forEach(x => aflojado.add(x));
    if (!c.recetas.length) avisos.push(`No encontramos comidas para ${NOMBRE_MOMENTO[m]} con tus restricciones`);
  }
  const conComida = momentos.filter(m => cands[m].length);
  const entreno = d.entreno && typeof d.entreno === 'object' ? d.entreno : {};
  const diasEntreno = lista(entreno.dias);
  const ctx = { catalogo, comps: complementos(d, catalogo) };
  const rescate = { catalogo, comps: complementos(d, catalogo, { todos: true }), medias: 2 * MAX_MEDIAS };

  const rnd = mulberry32(hashTexto(`${uidPersona}${semana}${semilla}`));
  const usos = new Map();
  const ayer = {};
  const dias = [];
  // Cupo: lo que les queda a las recetas de un momento (hasta 2 usos cada una) contra las comidas que
  // faltan de ese momento en la semana. Una receta es "segura" si usarla no deja ningún momento con
  // menos cupo que comidas pendientes más una de holgura (la regla del día anterior puede dejar afuera
  // una receta con cupo), o no lo empeora, si ya faltaba.
  const HOLGURA = 1;
  const pend = Object.fromEntries(conComida.map(m => [m, 7]));
  const cupo = (m, extra) => cands[m].reduce((a, r) => a + Math.max(0, 2 - (usos.get(r.id) || 0) - (r === extra ? 1 : 0)), 0);
  const sinAgotar = (r, m) => conComida.every(m2 => {
    const antes = cupo(m2, null) - pend[m2];
    const despues = cupo(m2, r) - pend[m2] + (m2 === m ? 1 : 0);
    return despues >= Math.min(HOLGURA, antes);
  });
  for (let i = 0; i < 7; i++) {
    const entrena = diasEntreno.includes(i) && HUECO[entreno.momento] !== undefined;
    const rep = conComida.length ? reparto(conComida, entrena ? entreno.momento : null) : [];
    const antes = { ...ayer }; // recetas del día anterior, por momento
    const hoy = new Set();
    let falta = 0; // proteína que las comidas anteriores del día no cubrieron: se suma a la meta de la siguiente
    const elegidas = rep.map(x => {
      const meta = { ...x, kcal: (obj.kcal * x.pct) / 100, prot: Math.max(0, (obj.prot * x.pct) / 100 + falta) };
      const e = elegirComida(cands[meta.momento], ayer[meta.momento], usos, meta, rnd, ctx, r => sinAgotar(r, meta.momento), hoy);
      hoy.add(e.r.id);
      pend[meta.momento]--;
      usos.set(e.r.id, (usos.get(e.r.id) || 0) + 1);
      ayer[meta.momento] = e.r.id;
      falta = meta.prot - e.e.prot;
      return { meta, ...e };
    });
    ajustarDia(elegidas, obj, piso, ctx);
    cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, ctx });
    // Rescate del piso: si el día sigue debajo, se permiten todos los complementos posibles (aunque no
    // estén tildados) y hasta 6 porciones.
    if (elegidas.length && totalDia(elegidas.map(x => x.e)).kcal < piso) ajustarDia(elegidas, obj, piso, rescate);
    const comidas = elegidas.map(({ meta, r, e, repetida }) => ({
      momento: meta.momento, receta_id: r.id, nombre: r.nombre, foto: r.foto ?? null,
      items: e.items, kcal: e.kcal, prot: e.prot, carb: e.carb, grasa: e.grasa, marca: meta.marca,
      ...(repetida ? { repetida: true } : {}),
    }));
    for (const c of comidas) {
      for (const it of c.items) if (it.complemento && Array.isArray(d.disponibles) && !d.disponibles.includes(it.alimento_id)) aflojado.add('disponibles');
    }
    const t = totalDia(comidas);
    const kcal = Math.round(t.kcal);
    const prot = r1(t.prot);
    const tope = comidas.length > 0 && kcal < piso;
    const aproximado = !comidas.length || Math.abs(kcal - obj.kcal) > TOL_DIA * obj.kcal || prot < PISO_PROT * obj.prot || tope;
    dias.push({ fecha: sumarDias(semana, i), entrena, comidas, kcal, prot, carb: r1(t.carb), grasa: r1(t.grasa), aproximado, tope });
  }
  return {
    semana, semilla, version_catalogo: catalogo.version, objetivos: obj, dias,
    aflojado: AFLOJABLES.filter(x => aflojado.has(x)), avisos,
  };
}
