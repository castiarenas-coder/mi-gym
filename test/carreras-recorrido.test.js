import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RADIO_TIERRA_M,
  PRECISION_MAX_M,
  VELOCIDAD_MAX_KMH,
  SALTOS_PARA_REINICIAR,
  MAX_PUNTOS_SYNC,
  haversine,
  filtrar,
  parciales,
  mejorTramo,
  reducir,
} from '../server/carreras/recorrido.js';

const GRADO_M = 111195.08;
const T0 = 1764300000000;

// Recta hacia el norte: metrosPorPaso / GRADO_M grados de latitud por punto.
function recta({ n, metrosPorPaso, dtMs, desde = { lat: -34.6, lon: -58.38 }, t0 = T0, tramo = 0, precision = 5, pausa = false }) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      t: t0 + i * dtMs,
      lat: desde.lat + (i * metrosPorPaso) / GRADO_M,
      lon: desde.lon,
      precision,
      pausa,
      tramo,
    });
  }
  return out;
}

// Punto siguiente a la recta `pts` (un paso mas).
function siguiente(pts, metrosPorPaso, dtMs) {
  const u = pts.at(-1);
  return { lat: u.lat + metrosPorPaso / GRADO_M, lon: u.lon, t: u.t + dtMs };
}

test('constantes del algoritmo', () => {
  assert.equal(RADIO_TIERRA_M, 6371008.8);
  assert.equal(PRECISION_MAX_M, 25);
  assert.equal(VELOCIDAD_MAX_KMH, 30);
  assert.equal(SALTOS_PARA_REINICIAR, 5);
  assert.equal(MAX_PUNTOS_SYNC, 500);
});

test('haversine: 1 grado de latitud mide 111195 m', () => {
  assert.ok(Math.abs(haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - 111195.08) < 0.5);
});

test('filtrar descarta precisión mayor a 25 m y acepta 25 justo', () => {
  const n = 10;
  const malo = recta({ n, metrosPorPaso: 10, dtMs: 3000 });
  malo[5].precision = 30;
  assert.equal(filtrar(malo).length, n - 1);
  const justo = recta({ n, metrosPorPaso: 10, dtMs: 3000 });
  justo[5].precision = 25;
  assert.equal(filtrar(justo).length, n);
});

test('filtrar acepta precisión desconocida (null)', () => {
  const pts = recta({ n: 10, metrosPorPaso: 10, dtMs: 3000, precision: null });
  assert.equal(filtrar(pts).length, 10);
});

test('filtrar descarta un salto a más de 30 km/h sin sumar distancia', () => {
  const pts = recta({ n: 11, metrosPorPaso: 10, dtMs: 3000 });
  const sexto = pts[5];
  const salto = { ...sexto, t: sexto.t + 1500, lat: sexto.lat + 200 / GRADO_M };
  pts.splice(6, 0, salto);
  const serie = filtrar(pts);
  assert.ok(Math.abs(serie.at(-1).d - 100) < 0.5);
  assert.equal(serie.length, 11);
  assert.ok(!serie.some((s) => s.t === salto.t));
});

test('filtrar reinicia la referencia tras 5 saltos seguidos (primer punto malo)', () => {
  const buena = recta({ n: 20, metrosPorPaso: 10, dtMs: 3000 });
  const malo = { ...buena[0], t: buena[0].t - 3000, lat: buena[0].lat - 1000 / GRADO_M };
  const serie = filtrar([malo, ...buena]);
  assert.equal(serie.length, 17);
  assert.ok(Math.abs(serie.at(-1).d - 150) < 1);
});

test('filtrar no suma distancia ni tiempo en pausa ni a través de la pausa', () => {
  const t0 = recta({ n: 11, metrosPorPaso: 10, dtMs: 3000 });
  const enPausa = recta({
    n: 5, metrosPorPaso: 75, dtMs: 3000, pausa: true,
    desde: siguiente(t0, 10, 3000), t0: siguiente(t0, 10, 3000).t,
  });
  const fin = siguiente(enPausa, 75, 3000);
  const t1 = recta({ n: 11, metrosPorPaso: 10, dtMs: 3000, tramo: 1, desde: fin, t0: fin.t });
  const serie = filtrar([...t0, ...enPausa, ...t1]);
  const ult = serie.at(-1);
  assert.ok(Math.abs(ult.d - 200) < 1, `d=${ult.d}`);
  assert.equal(ult.m, 60);
  assert.equal(serie.length, 22);
});

test('parciales a 5:00 por km parte cada km en 300 s y deja el resto', () => {
  const serie = filtrar(recta({ n: 251, metrosPorPaso: 10, dtMs: 3000 }));
  assert.deepEqual(parciales(serie), [
    { km: 1, distancia_m: 1000, duracion_s: 300 },
    { km: 2, distancia_m: 1000, duracion_s: 300 },
    { km: 3, distancia_m: 500, duracion_s: 150 },
  ]);
});

test('parciales omite un resto menor a 50 m', () => {
  const serie = filtrar(recta({ n: 204, metrosPorPaso: 10, dtMs: 3000 }));
  const p = parciales(serie);
  assert.equal(p.length, 2);
  assert.deepEqual(p.map((x) => x.km), [1, 2]);
});

test('mejorTramo encuentra el 5 km más rápido dentro de una carrera más larga', () => {
  const lento = recta({ n: 101, metrosPorPaso: 10, dtMs: 3600 }); // 1 km a 6:00/km
  const desde = siguiente(lento, 10, 3600);
  const rapido = recta({ n: 500, metrosPorPaso: 10, dtMs: 3000, desde, t0: desde.t }); // 5 km a 5:00/km
  const serie = filtrar([...lento, ...rapido]);
  const r = mejorTramo(serie, 5000);
  assert.ok(Math.abs(r - 1500) <= 2, `r=${r}`);
  assert.equal(mejorTramo(serie, 10000), null);
});

test('mejorTramo no cuenta el tiempo de pausa', () => {
  const a = recta({ n: 101, metrosPorPaso: 10, dtMs: 3000 });
  const fin = siguiente(a, 10, 3000);
  const b = recta({ n: 101, metrosPorPaso: 10, dtMs: 3000, tramo: 1, desde: fin, t0: fin.t + 3600000 });
  const serie = filtrar([...a, ...b]);
  const r = mejorTramo(serie, 2000);
  assert.ok(Math.abs(r - 600) <= 2, `r=${r}`);
});

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const decimales = (x) => (String(x).split('.')[1] ?? '').length;

test('reducir deja una recta en sus dos extremos', () => {
  const serie = filtrar(recta({ n: 2000, metrosPorPaso: 1, dtMs: 1000 }));
  const out = reducir(serie);
  assert.deepEqual(out, [[[r5(serie[0].lat), r5(serie[0].lon)], [r5(serie.at(-1).lat), r5(serie.at(-1).lon)]]]);
});

test('reducir deja a lo sumo 500 puntos en un zigzag y conserva los tramos', () => {
  const lonM = 1 / (GRADO_M * Math.cos((-34.6 * Math.PI) / 180));
  const serie = [];
  for (let tr = 0; tr < 2; tr++) {
    for (let i = 0; i < 1000; i++) {
      serie.push({
        t: T0 + (tr * 1000 + i) * 1000,
        lat: -34.6 + (tr * 5000 + i * 5) / GRADO_M,
        lon: -58.38 + (i % 2 ? 10 : -10) * lonM,
        tramo: tr, d: i, m: i,
      });
    }
  }
  const out = reducir(serie);
  assert.equal(out.length, 2);
  assert.ok(out[0].length + out[1].length <= 500);
  for (let tr = 0; tr < 2; tr++) {
    const orig = serie.filter((s) => s.tramo === tr);
    assert.deepEqual(out[tr][0], [r5(orig[0].lat), r5(orig[0].lon)]);
    assert.deepEqual(out[tr].at(-1), [r5(orig.at(-1).lat), r5(orig.at(-1).lon)]);
  }
  for (const tramo of out) for (const p of tramo) for (const v of p) assert.ok(decimales(v) <= 5);
});
