import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrar, MIGRACIONES, versionActual } from '../server/db.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const esperar = (ms = 5) => { const t = Date.now() + ms; while (Date.now() < t); };
const TABLAS = ['personas', 'rutinas', 'rutina_dias', 'rutina_ejercicios', 'sesiones', 'sesion_ejercicios', 'series_hechas', 'medidas', 'perfil', 'favoritos'];

function baseV6() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 6));
  db.exec(`
    INSERT INTO personas (id, nombre, color, creada) VALUES (2, 'Ana', '#fff', 'x');
    INSERT INTO ejercicios (id, nombre) VALUES ('A', 'A');
    INSERT INTO rutinas (id, nombre, persona_id) VALUES (1, 'R1', 1);
    INSERT INTO rutina_dias (id, rutina_id, nombre, orden) VALUES (1, 1, 'D1', 0);
    INSERT INTO rutina_ejercicios (id, dia_id, ejercicio_id) VALUES (1, 1, 'A');
    INSERT INTO sesiones (id, rutina_id, fecha, estado, persona_id) VALUES (1, 1, '2026-01-01T10:00:00.000Z', 'finalizada', 1);
    INSERT INTO sesion_ejercicios (sesion_id, ejercicio_id) VALUES (1, 'A');
    INSERT INTO series_hechas (sesion_id, ejercicio_id, n, peso_kg, reps) VALUES (1, 'A', 1, 50, 10);
    INSERT INTO medidas (persona_id, fecha, peso_kg) VALUES (1, '2026-01-01', 80), (2, '2026-01-02', 60);
    INSERT INTO perfil (persona_id, altura) VALUES (1, 175);
    INSERT INTO favoritos (persona_id, ejercicio_id) VALUES (1, 'A');
  `);
  return db;
}
const migrado = () => { const db = baseV6(); migrar(db); return db; };
const conteos = (db) => Object.fromEntries(TABLAS.map(t => [t, db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
const carrera = (db, uid = null) => db.prepare(`INSERT INTO carreras (uid, persona_id, inicio, fin, duracion_s, distancia_m)
  VALUES (?, 1, '2026-11-20T10:00:00.000Z', '2026-11-20T10:30:00.000Z', 1800, 5000)`).run(uid);

test('la migración 7 conserva todas las filas y crea carreras y carrera_puntos', () => {
  const db = baseV6();
  const antes = conteos(db);
  assert.equal(migrar(db), 10);
  assert.equal(versionActual(db), 10);
  assert.deepEqual(conteos(db), antes);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carrera_puntos').get().n, 0);
});

test('una carrera sin uid recibe un UUID v4 y marca de cambio', () => {
  const db = migrado();
  carrera(db);
  const f = db.prepare('SELECT uid, actualizado, modo, parciales, recorrido FROM carreras').get();
  assert.match(f.uid, UUID_V4);
  assert.match(f.actualizado, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(f.modo, 'libre');
  assert.equal(f.parciales, '[]');
  assert.equal(f.recorrido, '[]');
});

test('editar la nota mueve actualizado; insertar puntos no', () => {
  const db = migrado();
  carrera(db);
  const marca = () => db.prepare('SELECT actualizado a FROM carreras').get().a;
  const m0 = marca();
  esperar();
  db.exec("UPDATE carreras SET nota = 'linda'");
  const m1 = marca();
  assert.ok(m1 > m0);
  esperar();
  const id = db.prepare('SELECT id FROM carreras').get().id;
  db.prepare('INSERT INTO carrera_puntos (carrera_id, orden, t, lat, lon) VALUES (?, 0, 0, -34.6, -58.4)').run(id);
  assert.equal(marca(), m1);
});

test('borrar una carrera deja lápida carrera|uid', () => {
  const db = migrado();
  carrera(db);
  const { uid } = db.prepare('SELECT uid FROM carreras').get();
  db.exec('DELETE FROM carreras');
  assert.deepEqual(db.prepare('SELECT tipo, clave FROM sync_borrados').all().map(r => ({ ...r })), [{ tipo: 'carrera', clave: uid }]);
});

test('volver a crear una carrera con el mismo uid quita su lápida', () => {
  const db = migrado();
  carrera(db, 'u1');
  db.exec('DELETE FROM carreras');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sync_borrados').get().n, 1);
  carrera(db, 'u1');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sync_borrados').get().n, 0);
});

test('borrar una persona deja lápida de ella y de sus carreras con la misma fecha y se lleva los puntos', () => {
  const db = migrado();
  carrera(db);
  const c = db.prepare('SELECT id, uid FROM carreras').get();
  db.prepare('INSERT INTO carrera_puntos (carrera_id, orden, t, lat, lon) VALUES (?, 0, 0, 1, 1)').run(c.id);
  const uidP = db.prepare('SELECT uid FROM personas WHERE id = 1').get().uid;
  db.exec('DELETE FROM personas WHERE id = 1');
  const l = db.prepare('SELECT tipo, clave, fecha FROM sync_borrados').all().map(r => ({ ...r }));
  const p = l.find(x => x.tipo === 'persona' && x.clave === uidP);
  const k = l.find(x => x.tipo === 'carrera' && x.clave === c.uid);
  assert.ok(p && k);
  assert.equal(p.fecha, k.fecha);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carrera_puntos').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 0);
});

test('borrar una persona deja lápidas de rutina, sesión, medida, perfil, favorito y carrera', () => {
  const db = migrado();
  carrera(db);
  const uids = {
    rutina: db.prepare('SELECT uid FROM rutinas').get().uid,
    sesion: db.prepare('SELECT uid FROM sesiones').get().uid,
    carrera: db.prepare('SELECT uid FROM carreras').get().uid,
  };
  const uidP = db.prepare('SELECT uid FROM personas WHERE id = 1').get().uid;
  db.exec('DELETE FROM personas WHERE id = 1');
  const l = new Set(db.prepare('SELECT tipo, clave FROM sync_borrados').all().map(r => `${r.tipo}|${r.clave}`));
  for (const [tipo, uid] of Object.entries(uids)) assert.ok(l.has(`${tipo}|${uid}`), tipo);
  assert.ok(l.has(`medida|${uidP}|2026-01-01`));
  assert.ok(l.has(`perfil|${uidP}`));
  assert.ok(l.has(`favorito|${uidP}|A`));
  assert.ok(l.has(`persona|${uidP}`));
});

test('volver a migrar no falla ni duplica', () => {
  const db = baseV6();
  const antes = conteos(db);
  assert.equal(migrar(db), 10);
  assert.equal(migrar(db), 10);
  assert.deepEqual(conteos(db), antes);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'carreras_%'").get().n, 5);
});

test('la migración 8 reinicia la bajada (una versión anterior pasó de largo las clases) y conserva ultimo_envio', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 7));
  for (const k of ['cursor', 'eco', 'pendientes', 'rechazados', 'ultimo_envio']) db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?, ?)').run(k, 'x');
  assert.equal(migrar(db), 10);
  assert.deepEqual(db.prepare('SELECT clave FROM sync_estado').all().map(r => r.clave), ['ultimo_envio']);
});

test('la migración 7 reinicia la bajada y conserva ultimo_envio', () => {
  const db = baseV6();
  for (const k of ['cursor', 'eco', 'pendientes', 'rechazados', 'ultimo_envio']) db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?, ?)').run(k, 'x');
  migrar(db);
  assert.deepEqual(db.prepare('SELECT clave FROM sync_estado').all().map(r => r.clave), ['ultimo_envio']);
});
