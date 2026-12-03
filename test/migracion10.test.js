import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrar, MIGRACIONES, versionActual } from '../server/db.js';

const esperar = (ms = 5) => { const t = Date.now() + ms; while (Date.now() < t); };

function baseV9() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 9));
  db.exec(`
    INSERT INTO personas (id, nombre, color, creada) VALUES (2, 'Ana', '#fff', 'x');
    INSERT INTO medidas (persona_id, fecha, peso_kg) VALUES (1, '2026-01-01', 80);
    INSERT INTO nutricion_perfil (persona_id, datos) VALUES (1, '{"paso":2}');
    INSERT INTO nutricion_planes (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado)
      VALUES (1, '2026-12-07', 0, 1, '{}', '{}', 'g');
  `);
  return db;
}
const migrado = () => { const db = baseV9(); migrar(db); return db; };
const propio = (db, p = 1, nombre = 'Mate') => db.prepare(
  'INSERT INTO nutricion_alimentos_propios (persona_id, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .run(p, nombre, '1 taza', 200, 120, 2, 20, 3);
const comida = (db, p = 1, uid = null) => db.prepare(
  `INSERT INTO nutricion_registro (uid, persona_id, fecha, momento, origen, nombre, kcal) VALUES (?, ?, '2026-12-03', 'almuerzo', 'plan', 'Pollo', 500)`)
  .run(uid, p);

test('la migración 10 conserva lo de la 9 y crea las tablas de registro', () => {
  const db = baseV9();
  assert.equal(migrar(db), 10);
  assert.equal(versionActual(db), 10);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM medidas').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_perfil').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_planes').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_alimentos_propios').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_registro').get().n, 0);
  assert.equal(migrar(db), 10);
});

test('las tablas tienen exactamente las columnas del spec, sin extra', () => {
  const db = migrado();
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  assert.deepEqual(cols('nutricion_alimentos_propios'),
    ['id', 'uid', 'persona_id', 'nombre', 'porcion_texto', 'porcion_g', 'kcal', 'prot', 'carb', 'grasa', 'actualizado']);
  assert.deepEqual(cols('nutricion_registro'),
    ['id', 'uid', 'persona_id', 'fecha', 'momento', 'origen', 'semana', 'receta_id', 'alimento_id', 'propio_uid', 'nombre',
      'cantidad', 'unidad', 'gramos', 'kcal', 'prot', 'carb', 'grasa', 'ml', 'reemplaza', 'actualizado']);
});

test('la migración 10 reinicia la bajada y conserva ultimo_envio', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db, MIGRACIONES.filter(m => m.version <= 9));
  for (const k of ['cursor', 'eco', 'pendientes', 'rechazados', 'ultimo_envio']) db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?, ?)').run(k, 'x');
  assert.equal(migrar(db), 10);
  assert.deepEqual(db.prepare('SELECT clave FROM sync_estado').all().map(r => r.clave), ['ultimo_envio']);
});

test('uid y actualizado se asignan solos y editar mueve la marca', () => {
  const db = migrado();
  propio(db); comida(db);
  for (const t of ['nutricion_alimentos_propios', 'nutricion_registro']) {
    const f = db.prepare(`SELECT uid, actualizado FROM ${t}`).get();
    assert.match(f.uid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(f.actualizado, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  }
  const m0 = db.prepare('SELECT actualizado a FROM nutricion_registro').get().a;
  esperar();
  db.exec('UPDATE nutricion_registro SET kcal = 600');
  assert.ok(db.prepare('SELECT actualizado a FROM nutricion_registro').get().a > m0);
});

test('un uid dado (pm|...) se respeta y es único', () => {
  const db = migrado();
  comida(db, 1, 'pm|u1|2026-12-03|almuerzo');
  assert.equal(db.prepare('SELECT uid FROM nutricion_registro').get().uid, 'pm|u1|2026-12-03|almuerzo');
  assert.throws(() => comida(db, 1, 'pm|u1|2026-12-03|almuerzo'));
});

test('borrar un registro o un alimento deja lápida y volver a crearlo la quita', () => {
  const db = migrado();
  propio(db); comida(db, 1, 'pm|a|2026-12-03|almuerzo');
  const uidP = db.prepare('SELECT uid FROM nutricion_alimentos_propios').get().uid;
  db.exec('DELETE FROM nutricion_alimentos_propios; DELETE FROM nutricion_registro');
  const l = new Set(db.prepare('SELECT tipo, clave FROM sync_borrados').all().map(r => `${r.tipo}|${r.clave}`));
  assert.ok(l.has(`alimento_propio|${uidP}`));
  assert.ok(l.has('comida|pm|a|2026-12-03|almuerzo'));
  comida(db, 1, 'pm|a|2026-12-03|almuerzo');
  assert.ok(!db.prepare("SELECT 1 FROM sync_borrados WHERE tipo = 'comida'").get());
});

test('borrar una persona deja lápidas alimento_propio y comida con su fecha', () => {
  const db = migrado();
  propio(db); comida(db); comida(db);
  const uid = db.prepare('SELECT uid FROM personas WHERE id = 1').get().uid;
  const uidP = db.prepare('SELECT uid FROM nutricion_alimentos_propios').get().uid;
  const uidsC = db.prepare('SELECT uid FROM nutricion_registro').all().map(r => r.uid);
  db.exec('DELETE FROM personas WHERE id = 1');
  const l = db.prepare('SELECT tipo, clave, fecha FROM sync_borrados').all().map(r => ({ ...r }));
  const p = l.find(x => x.tipo === 'persona' && x.clave === uid);
  const a = l.find(x => x.tipo === 'alimento_propio' && x.clave === uidP);
  assert.ok(p && a);
  assert.equal(a.fecha, p.fecha);
  for (const u of uidsC) assert.equal(l.find(x => x.tipo === 'comida' && x.clave === u)?.fecha, p.fecha);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_registro').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutricion_alimentos_propios').get().n, 0);
});
