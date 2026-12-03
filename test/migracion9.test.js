import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrar, MIGRACIONES, versionActual } from '../server/db.js';

const esperar = (ms = 5) => { const t = Date.now() + ms; while (Date.now() < t); };
const TABLAS = ['personas', 'rutinas', 'sesiones', 'medidas', 'perfil', 'favoritos', 'carreras', 'mis_clases_categorias', 'mis_clases'];

function baseV8() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 8));
  db.exec(`
    INSERT INTO personas (id, nombre, color, creada) VALUES (2, 'Ana', '#fff', 'x');
    INSERT INTO ejercicios (id, nombre) VALUES ('A', 'A');
    INSERT INTO rutinas (id, nombre, persona_id) VALUES (1, 'R1', 1);
    INSERT INTO medidas (persona_id, fecha, peso_kg) VALUES (1, '2026-01-01', 80);
    INSERT INTO perfil (persona_id, altura) VALUES (1, 175);
    INSERT INTO favoritos (persona_id, ejercicio_id) VALUES (1, 'A');
    INSERT INTO mis_clases_categorias (persona_id, nombre, orden) VALUES (1, 'Movilidad', 1);
  `);
  return db;
}
const migrado = () => { const db = baseV8(); migrar(db); return db; };
const conteos = (db) => Object.fromEntries(TABLAS.map(t => [t, db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
const perfil = (db, p = 1) => db.prepare("INSERT INTO nutricion_perfil (persona_id, datos) VALUES (?, '{\"paso\":2}')").run(p);
const plan = (db, p = 1, semana = '2026-12-07') => db.prepare(`INSERT INTO nutricion_planes
  (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado) VALUES (?, ?, 0, 1, '{}', '{}', '2026-12-02T10:00:00.000Z')`).run(p, semana);

test('la migración 9 conserva todas las filas y crea las tablas de nutrición', () => {
  const db = baseV8();
  const antes = conteos(db);
  assert.equal(migrar(db), 10);
  assert.equal(versionActual(db), 10);
  assert.deepEqual(conteos(db), antes);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_perfil').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_planes').get().n, 0);
  assert.equal(migrar(db), 10);
});

test('la migración 9 reinicia la bajada y conserva ultimo_envio', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 8));
  for (const k of ['cursor', 'eco', 'pendientes', 'rechazados', 'ultimo_envio']) db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?, ?)').run(k, 'x');
  assert.equal(migrar(db), 10);
  assert.deepEqual(db.prepare('SELECT clave FROM sync_estado').all().map(r => r.clave), ['ultimo_envio']);
});

test('un perfil de nutrición recibe marca de cambio y editarlo la mueve', () => {
  const db = migrado();
  perfil(db);
  const marca = () => db.prepare('SELECT actualizado a FROM nutricion_perfil').get().a;
  const m0 = marca();
  assert.match(m0, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  esperar();
  db.exec("UPDATE nutricion_perfil SET datos = '{\"paso\":3}'");
  assert.ok(marca() > m0);
});

test('un plan recibe marca de cambio, es único por persona y semana', () => {
  const db = migrado();
  plan(db);
  assert.match(db.prepare('SELECT actualizado a FROM nutricion_planes').get().a, /^\d{4}-/);
  assert.throws(() => plan(db));
  plan(db, 1, '2026-12-14');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_planes').get().n, 2);
});

test('borrar un perfil o un plan deja lápida con su clave', () => {
  const db = migrado();
  perfil(db); plan(db);
  const uid = db.prepare('SELECT uid FROM personas WHERE id = 1').get().uid;
  db.exec('DELETE FROM nutricion_perfil; DELETE FROM nutricion_planes');
  const l = new Set(db.prepare('SELECT tipo, clave FROM sync_borrados').all().map(r => `${r.tipo}|${r.clave}`));
  assert.ok(l.has(`nutri_perfil|${uid}`));
  assert.ok(l.has(`nutri_plan|${uid}|2026-12-07`));
});

test('volver a crear un plan quita su lápida', () => {
  const db = migrado();
  plan(db);
  db.exec('DELETE FROM nutricion_planes');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sync_borrados').get().n, 1);
  plan(db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sync_borrados').get().n, 0);
});

test('borrar una persona deja lápidas nutri_perfil y nutri_plan con su fecha y se lleva las filas', () => {
  const db = migrado();
  perfil(db); plan(db); plan(db, 1, '2026-12-14');
  const uid = db.prepare('SELECT uid FROM personas WHERE id = 1').get().uid;
  db.exec('DELETE FROM personas WHERE id = 1');
  const l = db.prepare('SELECT tipo, clave, fecha FROM sync_borrados').all().map(r => ({ ...r }));
  const p = l.find(x => x.tipo === 'persona' && x.clave === uid);
  const np = l.find(x => x.tipo === 'nutri_perfil' && x.clave === uid);
  const a = l.find(x => x.tipo === 'nutri_plan' && x.clave === `${uid}|2026-12-07`);
  const b = l.find(x => x.tipo === 'nutri_plan' && x.clave === `${uid}|2026-12-14`);
  assert.ok(p && np && a && b);
  assert.equal(np.fecha, p.fecha);
  assert.equal(a.fecha, p.fecha);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_perfil').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_planes').get().n, 0);
});
