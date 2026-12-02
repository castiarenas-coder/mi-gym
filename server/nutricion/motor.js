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
const BANDA_KCAL = 0.025; // el escalado agrupa el error de kcal en bandas de 2,5 % y desempata por proteína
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
    o = { libre: { kcal: kL, prot: pL }, roles: ROLES_ESCALA.map(r => opcionesRol(receta, r, catalogo)).filter(Boolean) };
    porCat.set(receta, o);
  }
  return o;
}

/**
 * Escala una receta hacia una meta de kcal y proteína. Recorre la grilla de factores por rol
 * (0,5–2,0, paso 0,1, acotada a min_g..max_g y redondeada a paso_g; `libre` fijo en g_base) y elige
 * la combinación con menor error de kcal, medido en bandas de 2,5 %; dentro de la banda, la de menor
 * falta de proteína (en gramos enteros); después la de menor error exacto de kcal; y a igualdad, la
 * primera de la grilla.
 */
export function escalar(receta, kcalMeta, protMeta, catalogo) {
  const { libre, roles } = opcionesReceta(receta, catalogo);
  const meta = Math.max(kcalMeta, 1);
  let mejor = null;
  const idx = roles.map(() => 0);
  const evaluar = () => {
    let k = libre.kcal, p = libre.prot;
    for (let i = 0; i < roles.length; i++) { const o = roles[i].out[idx[i]]; k += o.kcal; p += o.prot; }
    const err = Math.abs(k - kcalMeta);
    const banda = Math.floor(err / meta / BANDA_KCAL);
    const falta = Math.round(Math.max(0, protMeta - p));
    if (!mejor || banda < mejor.banda || (banda === mejor.banda && (falta < mejor.falta || (falta === mejor.falta && err < mejor.err)))) {
      mejor = { banda, falta, err, idx: [...idx] };
    }
  };
  const recorrer = i => {
    if (i === roles.length) { evaluar(); return; }
    for (let j = 0; j < roles[i].out.length; j++) { idx[i] = j; recorrer(i + 1); }
  };
  recorrer(0);

  const gPorComp = new Map();
  roles.forEach((r, i) => r.comps.forEach((c, k) => gPorComp.set(c, r.out[mejor.idx[i]].gs[k])));
  const tot = { kcal: 0, prot: 0, carb: 0, grasa: 0 };
  const items = receta.componentes.map(c => {
    const a = catalogo.alimentos.get(c.alimento);
    const g = c.rol === 'libre' ? c.g_base : gPorComp.get(c);
    const x = aporte(a, g);
    tot.kcal += x.kcal; tot.prot += x.prot; tot.carb += x.carb; tot.grasa += x.grasa;
    return { alimento_id: a.id, nombre: a.nombre, g, porcion_texto: porcionTexto(g, a.porcion), kcal: Math.round(x.kcal), prot: r1(x.prot), carb: r1(x.carb), grasa: r1(x.grasa) };
  });
  return { items, kcal: Math.round(tot.kcal), prot: r1(tot.prot), carb: r1(tot.carb), grasa: r1(tot.grasa) };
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

const cumpleKcal = (e, kcal) => Math.abs(e.kcal - kcal) <= TOL_COMIDA * kcal;

/**
 * Elige y escala la receta de un momento. El sorteo baraja las candidatas; se descartan la del día
 * anterior (si hay al menos 2) y las ya usadas 2 veces (si no alcanza, se permite una 3.ª con marca
 * `repetida` y, como último recurso, cualquiera). Entre las permitidas, la primera que cumple ±10 %
 * de kcal y el 90 % de proteína; si ninguna, la primera con ±10 %; si no, la de menor error.
 */
function elegirComida(cands, ayer, usos, meta, rnd, catalogo) {
  const orden = barajar(cands, rnd);
  const sinAyer = cands.length >= 2 ? orden.filter(r => r.id !== ayer) : orden;
  const tandas = [
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 3),
    sinAyer,
  ];
  for (const t of tandas) {
    if (!t.length) continue;
    const escaladas = t.map(r => ({ r, e: escalar(r, meta.kcal, meta.prot, catalogo) }));
    const enKcal = escaladas.filter(x => cumpleKcal(x.e, meta.kcal));
    const ok = enKcal.find(x => x.e.prot >= PISO_PROT * meta.prot)
      ?? (enKcal.length ? enKcal.reduce((a, b) => (b.e.prot > a.e.prot ? b : a)) : null)
      ?? escaladas.reduce((a, b) => (Math.abs(b.e.kcal - meta.kcal) < Math.abs(a.e.kcal - meta.kcal) ? b : a));
    return { ...ok, repetida: (usos.get(ok.r.id) || 0) >= 2 };
  }
  return null;
}

const totalDia = comidas => comidas.reduce((t, c) => ({ kcal: t.kcal + c.kcal, prot: t.prot + c.prot, carb: t.carb + c.carb, grasa: t.grasa + c.grasa }), { kcal: 0, prot: 0, carb: 0, grasa: 0 });

/** Rango de kcal que alcanza una receta en la grilla (mínimo y máximo), guardado con sus opciones. */
function rangoReceta(receta, catalogo) {
  const o = opcionesReceta(receta, catalogo);
  if (!o.rango) o.rango = { min: escalar(receta, 0, 0, catalogo).kcal, max: escalar(receta, 1e7, 0, catalogo).kcal };
  return o.rango;
}

/**
 * Corrección del día con las recetas ya elegidas (hasta 4 vueltas). Si el total se va de ±5 %, o queda
 * bajo el piso, la diferencia se reparte entre las comidas según cuánto margen le queda a cada una
 * (hasta su máximo o su mínimo en la grilla). Si falta proteína, se sube la meta de proteína de todas,
 * que pesa dentro de la banda de kcal del escalado.
 */
const diaFuera = (t, obj, piso) => ({
  kcal: Math.abs(t.kcal - obj.kcal) > TOL_DIA * obj.kcal || t.kcal < piso,
  prot: t.prot < PISO_PROT * obj.prot,
});

function ajustarDia(elegidas, obj, piso, catalogo) {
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
      const r = rangoReceta(x.r, catalogo);
      return Math.max(0, dif > 0 ? r.max - x.e.kcal : x.e.kcal - r.min);
    });
    const suma = margen.reduce((a, b) => a + b, 0);
    if (malProt) fP *= obj.prot / Math.max(t.prot, 1);
    elegidas.forEach((x, k) => {
      const kcal = x.e.kcal + (suma > 0 ? (dif * margen[k]) / suma : 0);
      x.e = escalar(x.r, kcal, x.meta.prot * fP, catalogo);
    });
  }
}

/**
 * Si después del ajuste el día sigue fuera (kcal o proteína), prueba cambiar recetas: recorre las
 * comidas de la más floja a la más fuerte en lo que falta y, entre las candidatas permitidas (no la del
 * día anterior, menos de 2 usos), toma la que más aporta (más proteína dentro de ±10 % de las kcal de
 * esa comida, o más kcal alcanzables si falta energía). Cada cambio vuelve a ajustar el día.
 */
function cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, catalogo }) {
  let mal = diaFuera(totalDia(elegidas.map(x => x.e)), obj, piso);
  if (!mal.kcal && !mal.prot) return;
  const porProt = mal.prot;
  const fuerza = x => (porProt ? x.e.prot / Math.max(x.meta.prot, 1) : rangoReceta(x.r, catalogo).max / Math.max(x.meta.kcal, 1));
  const orden = [...elegidas].sort((a, b) => fuerza(a) - fuerza(b));
  for (const x of orden) {
    const m = x.meta.momento;
    const permitidas = cands[m].filter(r => r.id !== x.r.id && (cands[m].length < 2 || r.id !== antes[m]) && (usos.get(r.id) || 0) < 2);
    let mejor = null;
    for (const r of permitidas) {
      if (porProt) {
        const e = escalar(r, x.e.kcal, x.meta.prot, catalogo);
        if (Math.abs(e.kcal - x.e.kcal) <= TOL_COMIDA * x.e.kcal && e.prot > x.e.prot + 1 && (!mejor || e.prot > mejor.e.prot)) mejor = { r, e };
      } else {
        const cap = rangoReceta(r, catalogo).max;
        if (cap > rangoReceta(x.r, catalogo).max && (!mejor || cap > mejor.cap)) mejor = { r, cap };
      }
    }
    if (!mejor) continue;
    usos.set(x.r.id, usos.get(x.r.id) - 1);
    usos.set(mejor.r.id, (usos.get(mejor.r.id) || 0) + 1);
    ayer[m] = mejor.r.id;
    x.r = mejor.r;
    x.e = mejor.e ?? escalar(mejor.r, x.e.kcal, x.meta.prot, catalogo);
    x.repetida = false;
    ajustarDia(elegidas, obj, piso, catalogo);
    mal = diaFuera(totalDia(elegidas.map(y => y.e)), obj, piso);
    if (!mal.kcal && !mal.prot) return;
  }
}

/**
 * Arma el plan de la semana. Devuelve `{bloqueado}` o `{faltan}` si corresponde. El sorteo usa
 * mulberry32(FNV-1a(uidPersona + semana + semilla)), concatenados como texto, y consume números en
 * orden fijo: día por día, momento por momento. La meta del día es la suma de las metas de sus
 * comidas (= objetivos.kcal: los momentos sin candidatas ceden su parte a los demás).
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

  const rnd = mulberry32(hashTexto(`${uidPersona}${semana}${semilla}`));
  const usos = new Map();
  const ayer = {};
  const dias = [];
  for (let i = 0; i < 7; i++) {
    const entrena = diasEntreno.includes(i) && HUECO[entreno.momento] !== undefined;
    const rep = conComida.length ? reparto(conComida, entrena ? entreno.momento : null) : [];
    const antes = { ...ayer }; // recetas del día anterior, por momento
    let falta = 0; // proteína que las comidas anteriores del día no cubrieron: se suma a la meta de la siguiente
    const elegidas = rep.map(x => {
      const meta = { ...x, kcal: (obj.kcal * x.pct) / 100, prot: Math.max(0, (obj.prot * x.pct) / 100 + falta) };
      const e = elegirComida(cands[meta.momento], ayer[meta.momento], usos, meta, rnd, catalogo);
      usos.set(e.r.id, (usos.get(e.r.id) || 0) + 1);
      ayer[meta.momento] = e.r.id;
      falta = meta.prot - e.e.prot;
      return { meta, ...e };
    });
    ajustarDia(elegidas, obj, piso, catalogo);
    cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, catalogo });
    const comidas = elegidas.map(({ meta, r, e, repetida }) => ({
      momento: meta.momento, receta_id: r.id, nombre: r.nombre, foto: r.foto ?? null,
      items: e.items, kcal: e.kcal, prot: e.prot, carb: e.carb, grasa: e.grasa, marca: meta.marca,
      ...(repetida ? { repetida: true } : {}),
    }));
    const t = totalDia(comidas);
    const kcal = Math.round(t.kcal);
    const prot = r1(t.prot);
    const aproximado = !comidas.length || Math.abs(kcal - obj.kcal) > TOL_DIA * obj.kcal || prot < PISO_PROT * obj.prot || kcal < piso;
    dias.push({ fecha: sumarDias(semana, i), entrena, comidas, kcal, prot, carb: r1(t.carb), grasa: r1(t.grasa), aproximado });
  }
  return {
    semana, semilla, version_catalogo: catalogo.version, objetivos: obj, dias,
    aflojado: AFLOJABLES.filter(x => aflojado.has(x)), avisos,
  };
}
