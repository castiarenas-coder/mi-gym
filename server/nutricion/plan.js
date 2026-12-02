// Plan semanal: sorteo, elección de recetas, ajuste del día y armado del plan. Funciones puras, sin base.
// Importa de motor.js (que a su vez reexporta generarPlan): acá no se usa nada importado al cargar el módulo.
import { ORDEN, HUECO, AFLOJABLES, lista, momentosValidos, bloqueo, faltantes, faltaCuestionario, objetivos, reparto, candidatas, pisoKcal, hashTexto, mulberry32 } from './motor.js';
import {
  TOL_COMIDA, PISO_PROT, TECHO_PROT, MAX_MEDIAS, r1, cumpleKcal, cumple, claveComida, menor,
  escalar, escalarComida, complementos, rangoReceta,
} from './escalado.js';

const MOMENTOS_DEFECTO = ['desayuno', 'almuerzo', 'merienda', 'cena'];
const NOMBRE_MOMENTO = {
  desayuno: 'el desayuno', colacion_manana: 'la colación de la mañana', almuerzo: 'el almuerzo',
  merienda: 'la merienda', cena: 'la cena', colacion_noche: 'la colación de la noche',
};
const TOL_DIA = 0.05;
// Después del ajuste del día, cada comida puede quedar a ±25 % de su meta del reparto; más lejos, el día
// es aproximado. El ajuste apunta a ±20 % para dejar lugar al redondeo del escalado.
const TOL_REPARTO = 0.25;
const TOL_AJUSTE = 0.20;
// Margen extra de kcal que un complemento le da a una comida en el ajuste del día, como fracción de su
// meta del reparto (un complemento de hasta 3 porciones suele sumar alrededor de la mitad de una comida).
const MARGEN_COMPLEMENTO = 0.5;
// Una comida es "chica" para la reserva si su meta no pasa de 1,5 veces la meta más chica de su momento.
const RESERVA_FACTOR = 1.5;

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
 * `repetida` y, solo si todas las demás ya llegaron a 3, más).
 *
 * Preferencias blandas, en orden: recetas que no dejan sin cupo a otro momento de la semana (`seguro`),
 * que no se repiten en el mismo día y que no son de las pocas que alcanzan las comidas más chicas de
 * la semana (`reservada`, si esta comida no es chica). Si ninguna receta de una tanda llega a la meta,
 * se pasa a la siguiente. Dentro de una tanda: la primera que cumple ±10 % de kcal y el 90 % de proteína
 * sola; si ninguna, la primera que cumple con un complemento; si no, la mejor según `claveComida`.
 *
 * @param {object} o
 * @param {object[]} o.cands candidatas del momento
 * @param {string} [o.ayer] receta del día anterior en este momento
 * @param {Map} o.usos usos por receta en la semana
 * @param {object} o.meta {momento, kcal, prot, marca}
 * @param {Function} o.rnd generador del sorteo
 * @param {object} o.ctx {catalogo, comps}
 * @param {Function} [o.seguro] (receta) → true si no deja sin cupo a otro momento
 * @param {Set} [o.hoy] recetas ya usadas en el día
 * @param {Function} [o.reservada] (receta, meta) → true si conviene guardarla para una comida chica
 */
function elegirComida({ cands, ayer, usos, meta, rnd, ctx, seguro = () => true, hoy = new Set(), reservada = () => false }) {
  const orden = barajar(cands, rnd);
  const sinAyer = cands.length >= 2 ? orden.filter(r => r.id !== ayer) : orden;
  const tandas = [
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2 && seguro(r) && !hoy.has(r.id) && !reservada(r, meta)),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2 && seguro(r) && !hoy.has(r.id)),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2 && seguro(r)),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 2),
    sinAyer.filter(r => (usos.get(r.id) || 0) < 3),
    // Más de 3 usos: solo cuando ya no queda ninguna candidata (salvo la de ayer) con menos de 3, algo que
    // pasa con 2 candidatas o menos, o con muy pocas recetas para muchas comidas.
    sinAyer,
  ];
  // Mejor receta de una tanda: la primera que cumple sola; si no, la primera que cumple con complemento;
  // si no, la de mejor clave. `cumplio` dice si llegó a la meta.
  const buscar = t => {
    const solas = t.map(r => ({ r, e: escalar(r, meta.kcal, meta.prot, ctx.catalogo) }));
    // Entre las que cumplen solas, primero las que no se pasan del techo de proteína.
    const sola = solas.find(x => cumple(x.e, meta.kcal, meta.prot) && x.e.prot <= TECHO_PROT * Math.max(meta.prot, 1))
      ?? solas.find(x => cumple(x.e, meta.kcal, meta.prot));
    if (sola) return { ...sola, cumplio: true };
    let mejor = null, mc = null;
    for (const r of t) {
      const e = escalarComida(r, meta.kcal, meta.prot, ctx);
      const c = claveComida(e.kcal, e.prot, meta.kcal, meta.prot);
      if (!mejor || menor(c, mc)) { mejor = { r, e }; mc = c; }
      if (c[0] === 0) break;
    }
    return { ...mejor, cumplio: mc[0] === 0 };
  };
  const salida = x => ({ r: x.r, e: x.e, repetida: (usos.get(x.r.id) || 0) >= 2 });
  // Las cuatro primeras tandas (menos de 2 usos) son blandas: si una no tiene ninguna receta que llegue a la
  // meta, se mira la siguiente.
  // Orden de preferencia: cumple kcal y proteína; si no, al menos las kcal (±10 %); y a igual nivel, la
  // tanda más temprana.
  let elegida = null, nivel = 3;
  for (const [i, t] of tandas.slice(0, 4).entries()) {
    if (!t.length) continue;
    const x = buscar(t);
    const n = x.cumplio ? 0 : cumpleKcal(x.e, meta.kcal) ? 1 : 2;
    if (n < nivel) { elegida = x; nivel = n; }
    // La reserva pesa más que la proteína: sin reservadas, alcanza con llegar a las kcal.
    if (n === 0 || (i === 0 && n === 1)) break;
  }
  if (elegida) return salida(elegida);
  for (const t of tandas.slice(4)) if (t.length) return salida(buscar(t));
  return null;
}

const totalDia = comidas => comidas.reduce((t, c) => ({ kcal: t.kcal + c.kcal, prot: t.prot + c.prot, carb: t.carb + c.carb, grasa: t.grasa + c.grasa }), { kcal: 0, prot: 0, carb: 0, grasa: 0 });

const diaFuera = (t, obj, piso) => ({
  kcal: Math.abs(t.kcal - obj.kcal) > TOL_DIA * obj.kcal || t.kcal < piso,
  prot: t.prot < PISO_PROT * obj.prot,
});

/**
 * Corrección del día con las recetas ya elegidas (hasta 4 vueltas). Si el total se va de ±5 %, o queda
 * bajo el piso, la diferencia se reparte entre las comidas según cuánto margen le queda a cada una
 * (hasta su máximo o su mínimo en la grilla; con complementos posibles, MARGEN_COMPLEMENTO de su meta
 * de más), sin alejar ninguna comida más de TOL_AJUSTE de su meta del reparto (salvo en el rescate del
 * piso, que tiene prioridad). Si falta proteína, se sube
 * la meta de proteína de todas.
 */
function ajustarDia(elegidas, obj, piso, ctx, { tolAjuste = TOL_AJUSTE } = {}) {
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
      const extra = ctx.comps.length ? x.meta.kcal * MARGEN_COMPLEMENTO : 0;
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
    elegidas.forEach((x, k) => {
      const meta = Math.min(x.meta.kcal * (1 + tolAjuste), Math.max(x.meta.kcal * (1 - tolAjuste), metas[k]));
      x.e = escalarComida(x.r, meta, x.meta.prot * fP, ctx);
    });
  }
}

/**
 * Si después del ajuste el día sigue fuera (kcal o proteína), prueba cambiar recetas: recorre las
 * comidas de la más floja a la más fuerte en lo que falta y, entre las candidatas permitidas (no la del
 * día anterior, menos de 2 usos, no usada en el día y que no deja sin cupo a otro momento), toma la que más aporta (más proteína dentro de ±10 % de las kcal de
 * esa comida, o más kcal alcanzables si falta energía). Cada cambio vuelve a ajustar el día.
 */
function cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, ctx, seguroCambio = () => true }) {
  let mal = diaFuera(totalDia(elegidas.map(x => x.e)), obj, piso);
  if (!mal.kcal && !mal.prot) return;
  const porProt = mal.prot;
  const fuerza = x => (porProt ? x.e.prot / Math.max(x.meta.prot, 1) : rangoReceta(x.r, ctx.catalogo).max / Math.max(x.meta.kcal, 1));
  const orden = [...elegidas].sort((a, b) => fuerza(a) - fuerza(b));
  for (const x of orden) {
    const m = x.meta.momento;
    const permitidas = cands[m].filter(r => r.id !== x.r.id && (cands[m].length < 2 || r.id !== antes[m]) && (usos.get(r.id) || 0) < 2
      && !elegidas.some(y => y.r.id === r.id) && seguroCambio(r, x));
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
  f.push(...faltaCuestionario(perfil, np));
  if (f.length) return { faltan: f };
  if (np.datos.momentos != null && !momentosValidos(np.datos.momentos)) return { faltan: ['momentos'] };
  const obj = objetivos(perfil, peso_kg, np);
  if (!obj) return { faltan: ['perfil'] };
  const d = np.datos;
  const piso = pisoKcal(perfil, peso_kg);

  // Sin momentos elegidos se usan los de por defecto; un juego elegido inválido no arma plan.
  const pedidos = d.momentos == null ? MOMENTOS_DEFECTO : d.momentos;
  const momentos = [...pedidos].sort((x, y) => ORDEN.indexOf(x) - ORDEN.indexOf(y));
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
  // Reserva para comidas chicas: si en un momento la meta más chica de la semana (por ejemplo, una
  // colación de la noche en un día de entrenamiento) solo la alcanzan algunas recetas, esas recetas se
  // evitan en comidas que no son chicas (más de RESERVA_FACTOR veces esa meta), mientras haya otras que lleguen.
  const variantes = [null, ...(diasEntreno.length && HUECO[entreno.momento] !== undefined ? [entreno.momento] : [])];
  const metaMin = {};
  for (const v of variantes) for (const x of conComida.length ? reparto(conComida, v) : []) {
    const k = (obj.kcal * x.pct) / 100;
    metaMin[x.momento] = Math.min(metaMin[x.momento] ?? Infinity, k);
  }
  const reserva = new Map();
  for (const m of conComida) {
    const limite = (1 + TOL_REPARTO) * metaMin[m];
    const aptas = cands[m].filter(r => rangoReceta(r, catalogo).min <= limite);
    if (aptas.length < cands[m].length) for (const r of aptas) reserva.set(r.id, Math.min(reserva.get(r.id) ?? Infinity, metaMin[m]));
  }
  const reservada = (r, meta) => reserva.has(r.id) && meta.kcal > RESERVA_FACTOR * reserva.get(r.id);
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
      const e = elegirComida({ cands: cands[meta.momento], ayer: ayer[meta.momento], usos, meta, rnd, ctx, seguro: r => sinAgotar(r, meta.momento), hoy, reservada });
      hoy.add(e.r.id);
      pend[meta.momento]--;
      usos.set(e.r.id, (usos.get(e.r.id) || 0) + 1);
      ayer[meta.momento] = e.r.id;
      falta = meta.prot - e.e.prot;
      return { meta, ...e };
    });
    ajustarDia(elegidas, obj, piso, ctx);
    // Para un cambio, el cupo se mira como si la receta actual no se hubiera usado.
    const seguroCambio = (r, x) => {
      usos.set(x.r.id, usos.get(x.r.id) - 1); pend[x.meta.momento]++;
      const ok = sinAgotar(r, x.meta.momento);
      usos.set(x.r.id, usos.get(x.r.id) + 1); pend[x.meta.momento]--;
      return ok;
    };
    cambiarRecetas(elegidas, { cands, usos, ayer, antes, obj, piso, ctx, seguroCambio });
    // Rescate del piso: si el día sigue debajo, se permiten todos los complementos posibles (aunque no
    // estén tildados) y hasta 6 porciones.
    if (elegidas.length && totalDia(elegidas.map(x => x.e)).kcal < piso) ajustarDia(elegidas, obj, piso, rescate, { tolAjuste: Infinity });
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
    const fueraReparto = elegidas.some(x => Math.abs(x.e.kcal - x.meta.kcal) > TOL_REPARTO * x.meta.kcal);
    const aproximado = !comidas.length || Math.abs(kcal - obj.kcal) > TOL_DIA * obj.kcal || prot < PISO_PROT * obj.prot || tope || fueraReparto;
    dias.push({ fecha: sumarDias(semana, i), entrena, comidas, kcal, prot, carb: r1(t.carb), grasa: r1(t.grasa), aproximado, tope });
  }
  return {
    semana, semilla, version_catalogo: catalogo.version, objetivos: obj, dias,
    aflojado: AFLOJABLES.filter(x => aflojado.has(x)), avisos,
  };
}
