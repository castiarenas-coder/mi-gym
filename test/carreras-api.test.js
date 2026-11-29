import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { servidorDePrueba } from './helpers.js';

const GRADO_M = 111195.08;
const T0 = 1764300000000;
const ID1 = '11111111-1111-4111-8111-111111111111';
const AHORA = new Date(2026, 10, 25, 10, 0, 0); // miércoles; su lunes es 2026-11-23

let s;
let dir;
let avisos;
let persona; // { id, uid }
const pedir = (ruta, init = {}) => s.pedir(ruta, { ...init, headers: { 'x-persona': String(persona.id), ...init.headers } });

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carreras-api-'));
  avisos = 0;
  s = await servidorDePrueba({ carrerasDir: dir, ahora: () => new Date(AHORA), alImportarCarreras: () => { avisos++; } });
  persona = s.db.prepare('SELECT id, uid FROM personas ORDER BY id LIMIT 1').get();
});
afterEach(() => s.cerrar());

const iso = (y, m, d, h = 8) => new Date(y, m - 1, d, h).toISOString();
function insertar({ inicio, distancia_m = 5000, duracion_s = 1800, mejor_5k_s = null, mejor_10k_s = null, persona_id = persona.id, plan_id = null, plan_dia = null, modo = 'libre', objetivo = null }) {
  const fin = new Date(new Date(inicio).getTime() + duracion_s * 1000).toISOString();
  const r = s.db.prepare(`INSERT INTO carreras (persona_id, inicio, fin, duracion_s, distancia_m, modo, objetivo, plan_id, plan_dia, mejor_5k_s, mejor_10k_s)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(persona_id, inicio, fin, duracion_s, distancia_m, modo, objetivo, plan_id, plan_dia, mejor_5k_s, mejor_10k_s);
  return Number(r.lastInsertRowid);
}
const otraPersona = () => {
  s.db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Ana', '#fff', 'x')");
  return s.db.prepare("SELECT id, uid FROM personas WHERE nombre = 'Ana'").get();
};

function archivoCarrera(id, uid) {
  const ls = [JSON.stringify({ v: 1, tipo: 'inicio', id, persona: uid, modo: 'libre', objetivo: null, plan_id: null, plan_dia: null, t: T0 })];
  for (let i = 0; i < 20; i++) ls.push(JSON.stringify({ tipo: 'punto', t: T0 + i * 3000, lat: -34.6 + (i * 10) / GRADO_M, lon: -58.38, precision: 5, pausa: false }));
  ls.push(JSON.stringify({ tipo: 'fin', t: T0 + 60000 }));
  return ls.join('\n') + '\n';
}

test('iniciar libre devuelve la configuración con el uid de la persona y no guarda nada', async () => {
  const r = await pedir('/api/carreras/iniciar', { method: 'POST', body: { modo: 'libre' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.persona, persona.uid);
  assert.match(r.json.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(r.json.modo, 'libre');
  assert.equal(r.json.objetivo, null);
  assert.equal(r.json.intervalos, null);
  assert.equal(r.json.titulo, 'Carrera libre');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 0);
});

test('iniciar con objetivo devuelve el objetivo', async () => {
  const r = await pedir('/api/carreras/iniciar', { method: 'POST', body: { modo: 'objetivo', objetivo: { tipo: 'distancia', valor: 5000 } } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.objetivo, { tipo: 'distancia', valor: 5000 });
  assert.equal(r.json.titulo, 'Objetivo: 5 km');
});

test('iniciar un día de plan trae los intervalos del día', async () => {
  const r = await pedir('/api/carreras/iniciar', { method: 'POST', body: { modo: 'plan', plan_id: 'empezar', plan_dia: 0 } });
  assert.equal(r.status, 200);
  assert.equal(r.json.intervalos.length, 18);
  assert.equal(r.json.titulo, 'Empezar a correr · Semana 1, día 1');
  assert.equal(r.json.plan_id, 'empezar');
  assert.equal(r.json.plan_dia, 0);
  const c = await pedir('/api/carreras/iniciar', { method: 'POST', body: { modo: 'plan', plan_id: 'empezar', plan_dia: 23 } });
  assert.deepEqual(c.json.objetivo, { tipo: 'tiempo', valor: 1800 });
  assert.equal(c.json.intervalos, null);
});

test('iniciar valida modo, objetivo y día', async () => {
  const malos = [
    { modo: 'objetivo', objetivo: { tipo: 'distancia', valor: 50 } },
    { modo: 'objetivo', objetivo: { tipo: 'tiempo', valor: 30 } },
    { modo: 'objetivo', objetivo: { tipo: 'tiempo', valor: 99999 } },
    { modo: 'objetivo', objetivo: { tipo: 'otra', valor: 500 } },
    { modo: 'objetivo' },
    { modo: 'plan', plan_id: 'empezar', plan_dia: 99 },
    { modo: 'plan', plan_id: 'empezar', plan_dia: 1.5 },
    { modo: 'plan', plan_id: 'nada', plan_dia: 0 },
    { modo: 'plan' },
    { modo: 'x' },
    {},
  ];
  for (const body of malos) {
    const r = await pedir('/api/carreras/iniciar', { method: 'POST', body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(typeof r.json.error, 'string');
  }
});

test('importar trae las carreras terminadas, avisa al programador y es idempotente', async () => {
  const ruta = path.join(dir, `carrera-${ID1}.jsonl`);
  fs.writeFileSync(ruta, archivoCarrera(ID1, persona.uid));
  const a = await pedir('/api/carreras/importar', { method: 'POST' });
  assert.equal(a.status, 200);
  assert.equal(a.json.importadas.length, 1);
  assert.equal(a.json.importadas[0].uid, ID1);
  assert.deepEqual(a.json.descartadas, []);
  assert.equal(avisos, 1);
  fs.writeFileSync(ruta, archivoCarrera(ID1, persona.uid));
  const b = await pedir('/api/carreras/importar', { method: 'POST' });
  assert.equal(b.json.importadas[0].id, a.json.importadas[0].id);
  assert.equal(avisos, 1, 'ya_estaba no avisa de nuevo');
  assert.equal((await pedir('/api/carreras')).json.total, 1);
});

test('importar informa las descartadas e inválidas por uid', async () => {
  const id2 = '22222222-2222-4222-8222-222222222222';
  fs.writeFileSync(path.join(dir, `carrera-${ID1}.jsonl`), 'basura\n');
  fs.writeFileSync(path.join(dir, `carrera-${id2}.jsonl`), JSON.stringify({ v: 1, tipo: 'inicio', id: id2, persona: persona.uid, t: T0 }) + '\n');
  const r = await pedir('/api/carreras/importar', { method: 'POST' });
  assert.deepEqual(r.json.importadas, []);
  assert.deepEqual([...r.json.descartadas].sort(), [ID1, id2]);
  assert.equal(avisos, 0);
});

test('importar no toca una carrera en curso', async () => {
  const ruta = path.join(dir, `en-curso-${ID1}.jsonl`);
  fs.writeFileSync(ruta, archivoCarrera(ID1, persona.uid));
  const r = await pedir('/api/carreras/importar', { method: 'POST' });
  assert.deepEqual(r.json, { importadas: [], descartadas: [] });
  assert.equal(fs.existsSync(ruta), true);
});

test('listar y detalle solo muestran las carreras de la persona activa', async () => {
  const id = insertar({ inicio: iso(2026, 11, 20), distancia_m: 4000, duracion_s: 1200 });
  const l = await pedir('/api/carreras');
  assert.equal(l.json.total, 1);
  assert.equal(l.json.limit, 50);
  assert.equal(l.json.offset, 0);
  assert.equal(l.json.items[0].id, id);
  assert.equal(l.json.items[0].ritmo_s_km, 300);
  assert.equal(l.json.items[0].titulo, 'Carrera libre');
  const ana = otraPersona();
  const h = { headers: { 'x-persona': String(ana.id) } };
  assert.equal((await s.pedir('/api/carreras', h)).json.total, 0);
  assert.equal((await s.pedir(`/api/carreras/${id}`, h)).status, 404);
  assert.equal((await s.pedir(`/api/carreras/${id}`, { ...h, method: 'DELETE' })).status, 404);
  assert.equal((await s.pedir(`/api/carreras/${id}`, { ...h, method: 'PATCH', body: { nota: 'x' } })).status, 404);
  assert.equal((await pedir(`/api/carreras/${id}`)).status, 200);
});

test('listar pagina de la más nueva a la más vieja y no da ritmo con menos de 100 m', async () => {
  insertar({ inicio: iso(2026, 11, 1), distancia_m: 50, duracion_s: 60 });
  const b = insertar({ inicio: iso(2026, 11, 2) });
  const l = await pedir('/api/carreras?limit=1&offset=0');
  assert.equal(l.json.items.length, 1);
  assert.equal(l.json.items[0].id, b);
  const l2 = await pedir('/api/carreras?limit=1&offset=1');
  assert.equal(l2.json.items[0].ritmo_s_km, null);
  assert.equal((await pedir('/api/carreras?limit=0')).status, 400);
  assert.equal((await pedir('/api/carreras?offset=-1')).status, 400);
});

test('resumen agrupa km por semana del lunes y calcula récords', async () => {
  insertar({ inicio: iso(2026, 11, 23, 7), distancia_m: 5000, mejor_5k_s: 1500 });
  insertar({ inicio: iso(2026, 11, 29, 20), distancia_m: 12000, duracion_s: 4000, mejor_5k_s: 1450, mejor_10k_s: 3100 });
  insertar({ inicio: iso(2026, 11, 22, 20), distancia_m: 3000 });
  const r = await pedir('/api/carreras/resumen');
  assert.equal(r.status, 200);
  assert.equal(r.json.semanas.length, 12);
  assert.equal(r.json.semanas.at(-1).inicio, '2026-11-23');
  assert.equal(r.json.semanas.at(-1).distancia_m, 17000);
  assert.equal(r.json.semanas.at(-1).carreras, 2);
  assert.equal(r.json.semanas.at(-2).inicio, '2026-11-16');
  assert.equal(r.json.semanas.at(-2).distancia_m, 3000);
  assert.equal(r.json.semanas[0].inicio, '2026-09-07');
  assert.deepEqual(r.json.esta_semana, { distancia_m: 17000, carreras: 2 });
  assert.equal(r.json.total, 3);
  assert.equal(r.json.records.mejor_5k.segundos, 1450);
  assert.equal(r.json.records.mejor_10k.segundos, 3100);
  assert.equal(r.json.records.mas_larga.distancia_m, 12000);
  assert.ok(r.json.records.mas_larga.carrera_id > 0);
  assert.equal(r.json.records.mas_larga.inicio, iso(2026, 11, 29, 20));
});

test('resumen sin carreras no tiene récords', async () => {
  const r = await pedir('/api/carreras/resumen');
  assert.deepEqual(r.json.records, { mejor_5k: null, mejor_10k: null, mas_larga: null });
  assert.deepEqual(r.json.esta_semana, { distancia_m: 0, carreras: 0 });
  assert.equal(r.json.total, 0);
});

test('el detalle marca récord de 5 km frente a las anteriores', async () => {
  const a = insertar({ inicio: iso(2026, 11, 10), distancia_m: 6000, mejor_5k_s: 1600 });
  const primera = (await pedir(`/api/carreras/${a}`)).json;
  assert.deepEqual(primera.records, [{ tipo: '5k', valor: 1600, anterior: null }], 'la primera con 5 km es récord; la más larga necesita anteriores');
  const b = insertar({ inicio: iso(2026, 11, 15), distancia_m: 7000, mejor_5k_s: 1500 });
  const d = (await pedir(`/api/carreras/${b}`)).json;
  assert.deepEqual(d.records, [{ tipo: '5k', valor: 1500, anterior: 1600 }, { tipo: 'larga', valor: 7000, anterior: 6000 }]);
  for (const k of ['fin', 'nota', 'objetivo', 'plan_id', 'plan_dia', 'parciales', 'recorrido', 'titulo', 'modo']) assert.ok(k in d, k);
  const c = insertar({ inicio: iso(2026, 11, 20), distancia_m: 5000, mejor_5k_s: 1550 });
  assert.deepEqual((await pedir(`/api/carreras/${c}`)).json.records, []);
});

test('el detalle devuelve parciales y recorrido ya interpretados', async () => {
  const id = insertar({ inicio: iso(2026, 11, 10), modo: 'objetivo', objetivo: '{"tipo":"distancia","valor":5000}' });
  s.db.prepare('UPDATE carreras SET parciales = ?, recorrido = ? WHERE id = ?').run('[{"km":1,"s":300}]', '[[-34.6,-58.38]]', id);
  const d = (await pedir(`/api/carreras/${id}`)).json;
  assert.deepEqual(d.objetivo, { tipo: 'distancia', valor: 5000 });
  assert.deepEqual(d.parciales, [{ km: 1, s: 300 }]);
  assert.deepEqual(d.recorrido, [[-34.6, -58.38]]);
});

test('GET /planes marca completados y el siguiente día de la persona', async () => {
  let r = await pedir('/api/carreras/planes');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map(p => p.id), ['empezar', '5k', '10k']);
  const e = r.json[0];
  assert.equal(e.dias_por_semana, 3);
  assert.equal(e.semanas, 8);
  assert.equal(e.dias.length, 24);
  assert.deepEqual(Object.keys(e.dias[0]), ['numero', 'semana', 'dia', 'titulo', 'duracion_s']);
  assert.equal(e.dias[23].duracion_s, 1800);
  assert.deepEqual(e.completados, []);
  assert.equal(e.siguiente, 0);
  insertar({ inicio: iso(2026, 11, 10), plan_id: 'empezar', plan_dia: 0, duracion_s: 1800, distancia_m: 3000 });
  r = await pedir('/api/carreras/planes');
  assert.deepEqual(r.json[0].completados, [0]);
  assert.equal(r.json[0].siguiente, 1);
  assert.equal(r.json[1].siguiente, 0);
});

test('editar la nota y borrar', async () => {
  const id = insertar({ inicio: iso(2026, 11, 10) });
  const antes = s.db.prepare('SELECT actualizado FROM carreras WHERE id = ?').get(id).actualizado;
  await new Promise(r => setTimeout(r, 5));
  const p = await pedir(`/api/carreras/${id}`, { method: 'PATCH', body: { nota: 'Con calor' } });
  assert.equal(p.status, 200);
  assert.equal(p.json.nota, 'Con calor');
  const fila = s.db.prepare('SELECT nota, actualizado, uid FROM carreras WHERE id = ?').get(id);
  assert.equal(fila.nota, 'Con calor');
  assert.notEqual(fila.actualizado, antes);
  assert.equal((await pedir(`/api/carreras/${id}`, { method: 'PATCH', body: { nota: 'x'.repeat(501) } })).status, 400);
  assert.equal((await pedir(`/api/carreras/${id}`, { method: 'PATCH', body: { nota: 5 } })).status, 400);
  assert.equal((await pedir(`/api/carreras/${id}`, { method: 'PATCH', body: { nota: null } })).json.nota, null);
  const d = await pedir(`/api/carreras/${id}`, { method: 'DELETE' });
  assert.deepEqual(d.json, { ok: true });
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM carreras').get().n, 0);
  assert.ok(s.db.prepare("SELECT 1 FROM sync_borrados WHERE tipo = 'carrera' AND clave = ?").get(fila.uid));
  assert.equal((await pedir(`/api/carreras/${id}`)).status, 404);
});

test('un id que no es número da 404', async () => {
  assert.equal((await pedir('/api/carreras/abc')).status, 404);
});
