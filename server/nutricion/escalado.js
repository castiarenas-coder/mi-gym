// Escalado de recetas: grilla de factores por rol, mejor combinación, complementos y porción casera.
// Funciones puras, sin base.

const lista = v => (Array.isArray(v) ? v : []);

export const TOL_COMIDA = 0.10;
// Alimentos muy densos (frutos secos, semillas, aceites, manteca: más de 400 kcal cada 100 g) van como
// complemento en 2 porciones como máximo por comida (también en el rescate del piso).
export const KCAL_DENSO = 400;
export const MEDIAS_DENSO = 4;
// Complementos de porción grande que no son fruta (leche, yogur, tofu, cottage: 100 g o más por porción)
// van en 3 porciones como máximo, también en el rescate del piso (que si no llega a 6). Con 2 como tope
// el fuzz pasa de ~22 % a ~31 % de días aproximados, así que el tope queda en 3.
export const PORCION_GRANDE_G = 100;
export const PISO_PROT = 0.90;
// Techo blando de proteína: arriba del 130 % de la meta se prefieren opciones menos proteicas.
export const TECHO_PROT = 1.30;
// Al comparar comidas, dentro de ±5 % de la meta de kcal (la tolerancia del día) manda la proteína.
const BANDA_PROTEINA = 0.05;
export const BANDA_KCAL = 0.025; // el escalado agrupa el error de kcal en bandas de 2,5 % (mínimo BANDA_MIN kcal) y desempata por proteína
export const BANDA_MIN = 15;
// En comidas muy chicas la banda mínima no pasa del 10 % de la meta.
export const anchoBanda = kcalMeta => Math.max(kcalMeta * BANDA_KCAL, Math.min(BANDA_MIN, kcalMeta * 0.1));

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

export const r1 = v => Math.round(v * 10) / 10;
function gramos(c, factor, paso) {
  const lim = Math.min(c.max_g, Math.max(c.min_g, c.g_base * factor));
  let g = Math.round(lim / paso) * paso;
  if (g > c.max_g) g -= paso;
  if (g < c.min_g) g += paso;
  if (g > c.max_g || g <= 0) g = lim; // rango más chico que un paso: queda el valor acotado
  return g;
}
export function aporte(a, g) {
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

export const cumpleKcal = (e, kcal) => Math.abs(e.kcal - kcal) <= TOL_COMIDA * kcal;
export const cumple = (e, kcal, prot) => cumpleKcal(e, kcal) && e.prot >= PISO_PROT * prot;
export const MAX_MEDIAS = 6; // un complemento va de ½ a 3 porciones, en medias porciones

// Clave para comparar resultados de una comida: cumple o no, banda de kcal, falta de proteína, error.
export function claveComida(k, p, kcalMeta, protMeta) {
  const err = Math.abs(k - kcalMeta);
  const ok = err <= TOL_COMIDA * kcalMeta && p >= PISO_PROT * protMeta ? 0 : 1;
  // Dentro de ±5 % de kcal manda la proteína; más lejos, la banda de kcal.
  const banda = err <= BANDA_PROTEINA * kcalMeta ? 0 : 1 + Math.floor(err / anchoBanda(Math.max(kcalMeta, 1)));
  // A igual banda, la proteína de más (arriba del TECHO_PROT de la meta) también cuenta en contra.
  return [ok, banda, Math.round(Math.max(0, protMeta - p)), Math.round(Math.max(0, p - TECHO_PROT * protMeta)), err];
}
export const menor = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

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
 * complemento: recorre los complementos en el orden del catálogo y de ½ a 3 porciones (2 si es un
 * alimento denso, más de KCAL_DENSO kcal cada 100 g), reescalando la
 * receta para la meta que queda, y se queda con el mejor según `claveComida` (cuando falta proteína,
 * ganan los más proteicos). Si ninguno mejora, la receta queda sola.
 */
export function escalarComida(receta, kcalMeta, protMeta, ctx) {
  const { catalogo, comps } = ctx;
  const medias = ctx.medias ?? MAX_MEDIAS;
  const o = opcionesReceta(receta, catalogo);
  const sola = mejorCombo(o, kcalMeta, protMeta);
  let mejor = { clave: claveComida(sola.k, sola.p, kcalMeta, protMeta), combo: sola, comp: null };
  if (mejor.clave[0] === 0 || !comps.length) return armar(receta, sola, catalogo);
  const enReceta = new Set(receta.componentes.map(c => c.alimento));
  for (const a of comps) {
    if (enReceta.has(a.id)) continue;
    const tope = a.por100.kcal > KCAL_DENSO ? Math.min(medias, MEDIAS_DENSO) : (a.porcion.g >= PORCION_GRANDE_G && a.grupo !== 'frutas') ? Math.min(medias, MAX_MEDIAS) : medias;
    for (let m = 1; m <= tope; m++) {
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

/** Rango de kcal que alcanza una receta sola en la grilla (mínimo y máximo). */
export function rangoReceta(receta, catalogo) {
  const { combos } = opcionesReceta(receta, catalogo);
  return { min: combos[0].k, max: combos[combos.length - 1].k };
}
