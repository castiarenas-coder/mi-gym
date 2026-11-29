// Algoritmo del recorrido de una carrera (GPS): filtro, distancia, parciales,
// mejores tramos y reduccion para sincronizar. La Task 7 lo porta a Kotlin con
// los mismos nombres de constantes.
//
// Nota de tiempos: el tiempo en movimiento total de una carrera en otras capas
// es `duracion_s = total - pausas`; aqui `parciales` y `mejorTramo` usan los
// segundos punto a punto en movimiento (`serie.m`), por lo que pueden diferir
// en segundos del total.

export const RADIO_TIERRA_M = 6371008.8;
export const PRECISION_MAX_M = 25;
export const VELOCIDAD_MAX_KMH = 30;
export const SALTOS_PARA_REINICIAR = 5;
export const MAX_PUNTOS_SYNC = 500;

const aRad = (g) => (g * Math.PI) / 180;

/** Distancia en metros entre dos coordenadas. */
export function haversine(a, b) {
  const f1 = aRad(a.lat);
  const f2 = aRad(b.lat);
  const df = f2 - f1;
  const dl = aRad(b.lon - a.lon);
  const h = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function muestra(p, d, m) {
  return { t: p.t, lat: p.lat, lon: p.lon, tramo: p.tramo, d, m };
}

/**
 * Filtra puntos crudos (en orden de t) y acumula distancia y tiempo en movimiento.
 * El primer punto de cada tramo nunca se valida por velocidad (no hay referencia).
 */
export function filtrar(puntos) {
  const out = [];
  let ref = null;
  let rechazos = 0;
  let d = 0;
  let m = 0;
  for (const p of puntos) {
    if (p.pausa || (p.precision != null && p.precision > PRECISION_MAX_M)) continue;
    if (!ref || p.tramo !== ref.tramo) {
      out.push(muestra(p, d, m));
      ref = p;
      rechazos = 0;
      continue;
    }
    const dt = (p.t - ref.t) / 1000;
    if (dt <= 0) continue;
    const dist = haversine(ref, p);
    if ((dist / dt) * 3.6 > VELOCIDAD_MAX_KMH) {
      if (++rechazos < SALTOS_PARA_REINICIAR) continue;
      // Reinicio: el tiempo corre, la distancia no.
      m += dt;
      out.push(muestra(p, d, m));
      ref = p;
      rechazos = 0;
      continue;
    }
    d += dist;
    m += dt;
    out.push(muestra(p, d, m));
    ref = p;
    rechazos = 0;
  }
  return out;
}

/** Parciales por kilometro; el resto final solo cuenta si es de 50 m o mas. */
export function parciales(serie) {
  const out = [];
  if (serie.length < 2) return out;
  let k = 1;
  let tAnterior = 0;
  for (let i = 1; i < serie.length; i++) {
    const a = serie[i - 1];
    const b = serie[i];
    while (b.d >= k * 1000) {
      const tk = b.d === a.d ? b.m : a.m + ((k * 1000 - a.d) / (b.d - a.d)) * (b.m - a.m);
      out.push({ km: k, distancia_m: 1000, duracion_s: Math.round(tk - tAnterior) });
      tAnterior = tk;
      k++;
    }
  }
  const ultimo = serie.at(-1);
  const resto = ultimo.d - (k - 1) * 1000;
  if (resto >= 50) {
    out.push({ km: k, distancia_m: Math.round(resto), duracion_s: Math.round(ultimo.m - tAnterior) });
  }
  return out;
}

/** Menor tiempo (s, redondeado) para cubrir `metros` seguidos, o null si no se llega. */
export function mejorTramo(serie, metros) {
  let mejor = null;
  let i = 0;
  for (let j = 0; j < serie.length; j++) {
    if (serie[j].d - serie[0].d < metros) continue;
    while (i + 1 < j && serie[j].d - serie[i + 1].d >= metros) i++;
    const dist = serie[j].d - serie[i].d;
    if (dist < metros) continue;
    const c = ((serie[j].m - serie[i].m) * metros) / dist;
    if (mejor === null || c < mejor) mejor = c;
  }
  return mejor === null ? null : Math.round(mejor);
}

// Douglas-Peucker iterativo sobre puntos {x, y} en metros; devuelve indices a conservar.
function douglasPeucker(pts, epsilon) {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const pila = [[0, n - 1]];
  while (pila.length) {
    const [ini, fin] = pila.pop();
    const a = pts[ini];
    const b = pts[fin];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const largo = Math.hypot(dx, dy);
    let maxD = -1;
    let idx = -1;
    for (let i = ini + 1; i < fin; i++) {
      const p = pts[i];
      const dist = largo === 0
        ? Math.hypot(p.x - a.x, p.y - a.y)
        : Math.abs(dy * (p.x - a.x) - dx * (p.y - a.y)) / largo;
      if (dist > maxD) { maxD = dist; idx = i; }
    }
    if (maxD > epsilon) {
      keep[idx] = 1;
      pila.push([ini, idx], [idx, fin]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

const redondear5 = (v) => Math.round(v * 1e5) / 1e5;

/** Reduce la serie a un arreglo de [lat, lon] por tramo, con a lo sumo `max` puntos en total. */
export function reducir(serie, max = MAX_PUNTOS_SYNC) {
  const tramos = [];
  for (const s of serie) {
    const ult = tramos.at(-1);
    if (ult && ult.id === s.tramo) ult.puntos.push(s);
    else tramos.push({ id: s.tramo, puntos: [s] });
  }
  const proyectados = tramos.map(({ puntos }) => {
    const lat0 = puntos[0].lat;
    const lon0 = puntos[0].lon;
    const k = (Math.PI / 180) * RADIO_TIERRA_M;
    const c = Math.cos(aRad(lat0));
    return puntos.map((p) => ({ x: (p.lon - lon0) * c * k, y: (p.lat - lat0) * k }));
  });
  let epsilon = 2;
  let resultado = [];
  for (let intento = 0; intento <= 30; intento++) {
    resultado = tramos.map((t, i) => douglasPeucker(proyectados[i], epsilon));
    const total = resultado.reduce((s, r) => s + r.length, 0);
    if (total <= max) break;
    epsilon *= 2;
  }
  return tramos.map((t, i) => resultado[i].map((j) => [redondear5(t.puntos[j].lat), redondear5(t.puntos[j].lon)]));
}
