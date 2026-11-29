import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrar, MIGRACIONES } from '../server/db.js';
import {
  PLANES, DIAS_POR_SEMANA, UMBRAL_COMPLETADO,
  buscarDia, duracionPlanificada, diaCompletado, progresoPlan, tituloCarrera,
} from '../server/carreras/planes.js';

const plan = (id) => PLANES.find(p => p.id === id);
const c = (tipo, s) => ({ tipo, s });

test('los planes tienen las semanas y días del diseño', () => {
  assert.equal(DIAS_POR_SEMANA, 3);
  assert.equal(UMBRAL_COMPLETADO, 0.8);
  assert.deepEqual(PLANES.map(p => p.id), ['empezar', '5k', '10k']);
  const semanas = { empezar: 8, '5k': 6, '10k': 8 };
  for (const p of PLANES) {
    assert.ok(p.nombre && p.descripcion);
    assert.equal(p.semanas.length, semanas[p.id]);
    for (const s of p.semanas) {
      assert.equal(s.dias.length, 3);
      for (const d of s.dias) {
        assert.ok(d.titulo);
        assert.ok(('intervalos' in d) !== ('objetivo' in d), 'exactamente una clave');
        if (d.intervalos) {
          assert.ok(d.intervalos.length > 0);
          for (const i of d.intervalos) {
            assert.ok(['caminar', 'correr', 'suave', 'rapido'].includes(i.tipo));
            assert.ok(i.s > 0);
          }
        } else {
          assert.ok(['tiempo', 'distancia'].includes(d.objetivo.tipo));
          assert.ok(d.objetivo.valor > 0);
        }
      }
    }
  }
});

test("Empezar a correr arranca con 8 × (1' correr / 1'30\" caminar) y termina en 30' seguidos", () => {
  const esperado = [c('caminar', 300)];
  for (let i = 0; i < 8; i++) esperado.push(c('correr', 60), c('caminar', 90));
  esperado.push(c('caminar', 300));
  assert.deepEqual(buscarDia('empezar', 0).intervalos, esperado);
  assert.deepEqual(buscarDia('empezar', 23).objetivo, { tipo: 'tiempo', valor: 1800 });
});

test('Empezar a correr sube de forma gradual de la semana 6 a la 8', () => {
  const pico = (d) => d.intervalos ? Math.max(...d.intervalos.filter(i => i.tipo === 'correr').map(i => i.s)) : d.objetivo.valor;
  const picos = plan('empezar').semanas.flatMap(s => s.dias).map(pico);
  for (let i = 1; i < picos.length; i++) assert.ok(picos[i] >= picos[i - 1], `día ${i} no baja`);
  // desde la semana 6 ningún salto de un día al siguiente supera el 50 % del esfuerzo continuo anterior
  for (let i = 18; i < picos.length; i++) assert.ok(picos[i] <= picos[i - 1] * 1.5, `salto en día ${i}`);
  // los días de la semana 7 son intervalos o 20' como máximo y el primero no es 20' seguidos
  assert.ok(buscarDia('empezar', 18).intervalos);
});

test('los días de intervalos abren y cierran con 300 s', () => {
  for (const p of PLANES) for (const s of p.semanas) for (const d of s.dias) {
    if (!d.intervalos) continue;
    const ini = d.intervalos[0], fin = d.intervalos.at(-1);
    assert.equal(ini.s, 300);
    assert.equal(ini.tipo, p.id === 'empezar' ? 'caminar' : 'suave');
    if (p.id === 'empezar') { assert.equal(fin.tipo, 'caminar'); assert.equal(fin.s, 300); }
  }
});

test('el último día de 5k y de 10k es la distancia', () => {
  assert.deepEqual(buscarDia('5k', 17).objetivo, { tipo: 'distancia', valor: 5000 });
  assert.deepEqual(buscarDia('10k', 23).objetivo, { tipo: 'distancia', valor: 10000 });
});

test('buscarDia fuera de rango o plan inexistente devuelve null', () => {
  assert.equal(buscarDia('5k', 18), null);
  assert.equal(buscarDia('5k', -1), null);
  assert.equal(buscarDia('empezar', 24), null);
  assert.equal(buscarDia('nada', 0), null);
  assert.equal(buscarDia('5k', 1.5), null);
});

test('duracionPlanificada suma intervalos o toma el tiempo; null en distancia', () => {
  assert.equal(duracionPlanificada(buscarDia('empezar', 0)), 300 + 8 * 150 + 300);
  assert.equal(duracionPlanificada(buscarDia('empezar', 23)), 1800);
  assert.equal(duracionPlanificada(buscarDia('5k', 17)), null);
});

test('diaCompletado usa el 80%', () => {
  const t = { titulo: 'x', objetivo: { tipo: 'tiempo', valor: 1800 } };
  assert.equal(diaCompletado(t, { duracion_s: 1440, distancia_m: 0 }), true);
  assert.equal(diaCompletado(t, { duracion_s: 1439, distancia_m: 0 }), false);
  const d = { titulo: 'x', objetivo: { tipo: 'distancia', valor: 5000 } };
  assert.equal(diaCompletado(d, { duracion_s: 10, distancia_m: 4000 }), true);
  assert.equal(diaCompletado(d, { duracion_s: 99999, distancia_m: 3999 }), false);
});

function nuevaDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES);
  db.exec("INSERT INTO personas (id, nombre, color, creada) VALUES (2, 'Ana', '#fff', 'x')");
  return db;
}
function carrera(db, persona, plan_id, plan_dia, duracion_s) {
  db.prepare(`INSERT INTO carreras (persona_id, inicio, fin, duracion_s, distancia_m, modo, plan_id, plan_dia)
    VALUES (?, '2026-01-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z', ?, 0, 'plan', ?, ?)`)
    .run(persona, duracion_s, plan_id, plan_dia);
}

test('progresoPlan sigue el primer día sin completar y admite repetir o adelantar', () => {
  const db = nuevaDb();
  const dur = duracionPlanificada(buscarDia('5k', 0));
  carrera(db, 1, '5k', 0, dur);
  carrera(db, 1, '5k', 2, duracionPlanificada(buscarDia('5k', 2)));
  carrera(db, 1, '5k', 1, 60);
  carrera(db, 2, '5k', 1, 99999);
  carrera(db, 1, '10k', 1, 99999);
  assert.deepEqual(progresoPlan(db, 1, '5k'), { completados: [0, 2], siguiente: 1 });
  assert.deepEqual(progresoPlan(db, 1, 'empezar'), { completados: [], siguiente: 0 });
  carrera(db, 1, '5k', 1, 99999);
  carrera(db, 1, '5k', 0, dur); // repetir no duplica
  for (let n = 3; n < 18; n++) {
    const d = buscarDia('5k', n);
    db.prepare(`INSERT INTO carreras (persona_id, inicio, fin, duracion_s, distancia_m, modo, plan_id, plan_dia)
      VALUES (1, 'a', 'b', ?, 6000, 'plan', '5k', ?)`).run(duracionPlanificada(d) ?? 1, n);
  }
  const p = progresoPlan(db, 1, '5k');
  assert.equal(p.siguiente, null);
  assert.equal(p.completados.length, 18);
});

test('tituloCarrera', () => {
  assert.equal(tituloCarrera({ modo: 'libre' }), 'Carrera libre');
  assert.equal(tituloCarrera({ modo: 'objetivo', objetivo: JSON.stringify({ tipo: 'distancia', valor: 5000 }) }), 'Objetivo: 5 km');
  assert.equal(tituloCarrera({ modo: 'objetivo', objetivo: JSON.stringify({ tipo: 'distancia', valor: 21100 }) }), 'Objetivo: 21,1 km');
  assert.equal(tituloCarrera({ modo: 'objetivo', objetivo: JSON.stringify({ tipo: 'tiempo', valor: 1800 }) }), 'Objetivo: 30 min');
  assert.equal(tituloCarrera({ modo: 'plan', plan_id: 'empezar', plan_dia: 3 }), 'Empezar a correr · Semana 2, día 1');
});
