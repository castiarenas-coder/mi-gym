import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { leerArchivo, resumirCarrera, importarArchivo, importarPendientes } from '../server/carreras/importar.js';

const GRADO_M = 111195.08;
const T0 = 1764300000000;
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

const linea = (o) => JSON.stringify(o);
const cabecera = (id, persona, t = T0) => linea({ v: 1, tipo: 'inicio', id, persona, modo: 'libre', objetivo: null, plan_id: null, plan_dia: null, t });
// n puntos cada dtMs hacia el norte, `m` metros por paso.
function puntos(n, { t = T0, dtMs = 3000, m = 10, lat0 = -34.6 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(linea({ tipo: 'punto', t: t + i * dtMs, lat: lat0 + (i * m) / GRADO_M, lon: -58.38, precision: 5, pausa: false }));
  return out;
}
const texto = (...ls) => ls.flat().join('\n') + '\n';

function carpeta() { return fs.mkdtempSync(path.join(os.tmpdir(), 'carreras-')); }
function persona(db, uid) { return db.prepare('SELECT id FROM personas WHERE uid = ?').get(uid).id; }
function primeraPersona(db) { return db.prepare('SELECT uid FROM personas ORDER BY id LIMIT 1').get().uid; }
function carreraValida(id, db, n = 20) {
  return texto(cabecera(id, primeraPersona(db)), puntos(n), linea({ tipo: 'fin', t: T0 + n * 3000 }));
}

test('leerArchivo ignora una última línea cortada', () => {
  const t = texto(cabecera(ID1, 'p'), puntos(20)) + '{"tipo":"pun';
  const l = leerArchivo(t);
  assert.equal(l.puntos.length, 20);
  assert.equal(l.fin, T0 + 19 * 3000);
});

test('leerArchivo sin cabecera válida devuelve null y descarta líneas inválidas', () => {
  assert.equal(leerArchivo('basura\n{"x":1}\n'), null);
  const t = texto(cabecera(ID1, 'p'), puntos(3), linea({ tipo: 'punto', t: T0 + 99999, lat: 95, lon: 0 }), linea({ tipo: 'punto', t: T0 + 1000, lat: -34.6, lon: -58.3 }));
  assert.equal(leerArchivo(t).puntos.length, 3, 'fuera de rango y no crecientes se descartan');
});

test('resumirCarrera calcula duración sin pausas y distancia con el filtro', () => {
  const t = texto(
    cabecera(ID1, 'p'),
    puntos(15, { t: T0 }),
    linea({ tipo: 'pausa', t: T0 + 45000 }),
    linea({ tipo: 'reanudar', t: T0 + 105000 }),
    puntos(15, { t: T0 + 105000, lat0: -34.6 + 150 / GRADO_M }),
    linea({ tipo: 'fin', t: T0 + 150000 }),
  );
  const r = resumirCarrera(leerArchivo(t));
  assert.equal(r.duracion_s, 90);
  assert.ok(Math.abs(r.distancia_m - 280) <= 1, `distancia ${r.distancia_m}`);
  assert.equal(r.parciales.length, 1);
  assert.equal(r.parciales[0].distancia_m, 280);
  assert.equal(r.mejor_5k_s, null);
  assert.ok(Array.isArray(r.recorrido) && r.recorrido.length >= 1);
  assert.equal(r.inicio, new Date(T0).toISOString());
  assert.equal(r.fin, new Date(T0 + 150000).toISOString());
});

test('importar guarda la carrera, todos los puntos válidos y borra el archivo', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  const ruta = path.join(dir, `carrera-${ID1}.jsonl`);
  const ls = [cabecera(ID1, primeraPersona(db)), ...puntos(10),
    linea({ tipo: 'pausa', t: T0 + 30000 }),
    linea({ tipo: 'punto', t: T0 + 33000, lat: -34.5, lon: -58.38, precision: 5, pausa: true }),
    linea({ tipo: 'punto', t: T0 + 36000, lat: -34.5, lon: -58.38, precision: 90, pausa: false }),
    linea({ tipo: 'reanudar', t: T0 + 40000 }),
    ...puntos(5, { t: T0 + 41000 }),
    linea({ tipo: 'fin', t: T0 + 60000 })];
  fs.writeFileSync(ruta, texto(ls));
  const r = importarArchivo(db, ruta);
  assert.equal(r.estado, 'importada');
  assert.equal(r.uid, ID1);
  const fila = db.prepare('SELECT * FROM carreras WHERE uid = ?').get(ID1);
  assert.equal(fila.id, r.id);
  assert.equal(fila.duracion_s, 50);
  const pts = db.prepare('SELECT * FROM carrera_puntos WHERE carrera_id = ? ORDER BY orden').all(fila.id);
  assert.equal(pts.length, 17);
  assert.equal(pts[0].orden, 0);
  assert.equal(pts.filter(p => p.pausa === 1).length, 1);
  assert.ok(pts.some(p => p.precision === 90));
  assert.equal(fs.existsSync(ruta), false);
});

test('importar dos veces el mismo archivo no duplica', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  const ruta = path.join(dir, `carrera-${ID1}.jsonl`);
  fs.writeFileSync(ruta, carreraValida(ID1, db));
  const a = importarArchivo(db, ruta);
  fs.writeFileSync(ruta, carreraValida(ID1, db));
  const b = importarArchivo(db, ruta);
  assert.equal(b.estado, 'ya_estaba');
  assert.equal(b.id, a.id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 1);
  assert.equal(fs.existsSync(ruta), false);
});

test('una carrera huérfana con la última línea cortada se importa como finalizada al arrancar', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  const ruta = path.join(dir, `en-curso-${ID1}.jsonl`);
  fs.writeFileSync(ruta, texto(cabecera(ID1, primeraPersona(db)), puntos(20)) + '{"tipo":"pun');
  assert.deepEqual(importarPendientes(db, dir), []);
  assert.equal(fs.existsSync(ruta), true);
  const r = importarPendientes(db, dir, { huerfanas: true });
  assert.equal(r.length, 1);
  assert.equal(r[0].estado, 'importada');
  const fila = db.prepare('SELECT fin FROM carreras WHERE uid = ?').get(ID1);
  assert.equal(fila.fin, new Date(T0 + 19 * 3000).toISOString());
  assert.equal(fs.existsSync(ruta), false);
});

test('una carrera sin señal o de menos de 30 s se descarta y se aparta el archivo', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  const a = path.join(dir, `carrera-${ID1}.jsonl`);
  fs.writeFileSync(a, texto(cabecera(ID1, primeraPersona(db)), puntos(1), linea({ tipo: 'fin', t: T0 + 5000 })));
  const ra = importarArchivo(db, a);
  assert.equal(ra.estado, 'descartada');
  assert.equal(ra.uid, ID1);
  assert.equal(fs.existsSync(path.join(dir, `descartada-${ID1}.jsonl`)), true);
  assert.equal(fs.existsSync(a), false);
  const b = path.join(dir, `carrera-${ID2}.jsonl`);
  fs.writeFileSync(b, texto(cabecera(ID2, primeraPersona(db)), puntos(8, { dtMs: 3000 }), linea({ tipo: 'fin', t: T0 + 21000 })));
  assert.equal(importarArchivo(db, b).estado, 'descartada');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 0);
});

test('la carrera de una persona unificada va a la conservada y la de una borrada a la primera persona', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Ana', '#fff', 'x'), ('Beto', '#fff', 'x')");
  const [ana, beto] = db.prepare("SELECT uid FROM personas WHERE nombre IN ('Ana','Beto') ORDER BY id").all().map(p => p.uid);
  db.prepare("INSERT INTO sync_alias (origen, destino, actualizado, datos) VALUES (?, ?, 'x', '{}')").run(ana, beto);
  const f1 = path.join(dir, `carrera-${ID1}.jsonl`);
  fs.writeFileSync(f1, texto(cabecera(ID1, ana), puntos(20), linea({ tipo: 'fin', t: T0 + 60000 })));
  assert.equal(importarArchivo(db, f1).estado, 'importada');
  assert.equal(db.prepare('SELECT persona_id FROM carreras WHERE uid = ?').get(ID1).persona_id, persona(db, beto));
  const f2 = path.join(dir, `carrera-${ID2}.jsonl`);
  fs.writeFileSync(f2, texto(cabecera(ID2, 'uid-que-no-existe'), puntos(20), linea({ tipo: 'fin', t: T0 + 60000 })));
  assert.equal(importarArchivo(db, f2).estado, 'importada');
  const min = db.prepare('SELECT MIN(id) m FROM personas').get().m;
  assert.equal(db.prepare('SELECT persona_id FROM carreras WHERE uid = ?').get(ID2).persona_id, min);
});

test('un archivo sin cabecera queda como inválido y no frena a los demás', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, `carrera-${ID1}.jsonl`), 'esto no es una carrera\n');
  fs.writeFileSync(path.join(dir, `carrera-${ID2}.jsonl`), carreraValida(ID2, db));
  const r = importarPendientes(db, dir);
  assert.deepEqual(r.map(x => x.estado).sort(), ['importada', 'invalida']);
  assert.equal(r.find(x => x.estado === 'invalida').uid, ID1, 'el uid de una inválida sale del nombre del archivo');
  assert.equal(fs.existsSync(path.join(dir, `invalida-carrera-${ID1}.jsonl`)), true);
  assert.equal(importarPendientes(db, dir).length, 0, 'el inválido apartado no se vuelve a procesar');
});

test('importarPendientes con carpeta inexistente devuelve []; un error en un archivo no frena al resto', () => {
  const db = openDb(':memory:');
  assert.deepEqual(importarPendientes(db, path.join(os.tmpdir(), 'no-existe-carreras-xyz')), []);
  const dir = carpeta();
  // Un directorio con nombre de archivo de carrera: leerlo falla y queda para el próximo intento.
  fs.mkdirSync(path.join(dir, `carrera-${ID1}.jsonl`));
  fs.writeFileSync(path.join(dir, `carrera-${ID2}.jsonl`), carreraValida(ID2, db));
  const orig = console.error; console.error = () => {};
  let r; try { r = importarPendientes(db, dir); } finally { console.error = orig; }
  assert.equal(r.length, 1);
  assert.equal(r[0].estado, 'importada');
  assert.equal(fs.existsSync(path.join(dir, `carrera-${ID1}.jsonl`)), true);
});

test('el id sale del nombre del archivo: un id raro en la cabecera no escapa de la carpeta', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  const malo = '../../escapado';
  const ruta = path.join(dir, `carrera-${ID1}.jsonl`);
  fs.writeFileSync(ruta, texto(cabecera(malo, primeraPersona(db)), puntos(1), linea({ tipo: 'fin', t: T0 + 5000 })));
  const r = importarArchivo(db, ruta);
  assert.equal(r.estado, 'descartada');
  assert.equal(r.uid, ID1);
  assert.equal(fs.existsSync(path.join(dir, `descartada-${ID1}.jsonl`)), true);
  const ruta2 = path.join(dir, `carrera-${ID2}.jsonl`);
  fs.writeFileSync(ruta2, texto(cabecera(malo, primeraPersona(db)), puntos(20), linea({ tipo: 'fin', t: T0 + 60000 })));
  assert.equal(importarArchivo(db, ruta2).uid, ID2);
  assert.ok(db.prepare('SELECT 1 FROM carreras WHERE uid = ?').get(ID2));
});

test('un nombre que no es de carrera con id válido se rechaza sin tocar el archivo', () => {
  const db = openDb(':memory:');
  const dir = carpeta();
  for (const nombre of ['carrera-..%2f..%2fx.jsonl', 'carrera-' + 'a'.repeat(36) + '.jsonl', 'otra.jsonl']) {
    const ruta = path.join(dir, nombre);
    fs.writeFileSync(ruta, carreraValida(ID1, db));
    assert.throws(() => importarArchivo(db, ruta));
    assert.equal(fs.existsSync(ruta), true);
  }
});
