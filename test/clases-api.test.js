import { test, afterEach } from 'node:test';
import express from 'express';
import { clasesRouter } from '../server/routes/clases.js';
import assert from 'node:assert/strict';
import { servidorDePrueba } from './helpers.js';
import { guardar } from '../server/sync/motor.js';
import { ErrorSupabase } from '../server/sync/supabase.js';
import { MENSAJE_LINK } from '../server/clases/youtube.js';

const SUPA = { url: 'https://abc.supabase.co', anonKey: 'ANON' };
const sinTimers = { setInterval: () => ({}), setTimeout: () => ({}), clearInterval() {}, clearTimeout() {} };
const abiertos = [];
afterEach(() => { while (abiertos.length) abiertos.pop()(); });

const ID1 = 'dQw4w9WgXcQ';
const ID2 = 'aaaaaaaaaaa';
const ID3 = 'bbbbbbbbbbb';
const link = id => `https://youtu.be/${id}`;
const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

const NUBE = () => [
  { id: UUID_B, nombre: 'Pro cardio', pro: true, orden: 2, clases_videos: [{ id: 'v3', titulo: 'Cardio 1', youtube_id: ID3, minutos: 20, orden: 0 }] },
  { id: UUID_A, nombre: 'Yoga', pro: false, orden: 1, clases_videos: [{ id: 'v2', titulo: 'Yoga B', youtube_id: ID2, minutos: 15, orden: 1 }, { id: 'v1', titulo: 'Yoga A', youtube_id: ID1, minutos: 10, orden: 0 }] },
];

function clienteFalso() {
  const c = {
    info: { id: 'u-1', email: 'a@b.com', plan: 'gratis', consentimiento_en: null },
    nube: NUBE(), llamadas: [], error: null, filas: null,
    cuenta: async () => ({ ...c.info }),
    cerrarSesion: async () => {},
    borrarCuenta: async () => {},
    clasesPublicas: async () => c.nube,
    escribirClases: async (args) => { c.llamadas.push(args); if (c.error) throw c.error; return c.filas ?? [{ id: 'fila-1' }]; },
  };
  return c;
}

async function servidor({ cliente = clienteFalso(), admin = false, plan = 'gratis', fetchFn } = {}) {
  const s = await servidorDePrueba({ supabase: SUPA, timers: sinTimers, cliente, fetchFn });
  guardar(s.db, 'plan', plan);
  if (admin) guardar(s.db, 'admin', '1');
  abiertos.push(s.cerrar);
  return { s, cliente };
}
const H = (p = 1) => ({ 'x-persona': String(p) });
const get = (s, ruta = '/api/clases', p = 1) => s.pedir(ruta, { headers: H(p) });
const mandar = (s, metodo, ruta, body, p = 1) => s.pedir(ruta, { method: metodo, headers: H(p), body });
const nuevaCategoria = async (s, nombre, p = 1) => (await mandar(s, 'POST', '/api/clases/mias/categorias', { nombre }, p)).json.id;

test('GET arma Rumbo + propias + Mis clases en orden', async () => {
  const { s } = await servidor();
  const propia = await nuevaCategoria(s, 'Mi rutina');
  await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${propia}`, link: link(ID1), titulo: 'En mi cat' });
  await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `rumbo:${UUID_A}`, link: link(ID2), titulo: 'Extra yoga', minutos: 5 });
  const r = await get(s);
  assert.equal(r.status, 200);
  assert.equal(r.json.sin_conexion, false);
  assert.equal(r.json.admin, false);
  const cats = r.json.categorias;
  assert.deepEqual(cats.map(c => c.ref), [`rumbo:${UUID_A}`, `rumbo:${UUID_B}`, `propia:${propia}`]);
  assert.deepEqual(cats[0].clases.map(c => [c.origen, c.titulo]), [['rumbo', 'Yoga A'], ['rumbo', 'Yoga B'], ['propia', 'Extra yoga']]);
  assert.equal(cats[0].origen, 'rumbo');
  assert.equal(cats[0].cantidad, 3);
  assert.equal(cats[1].bloqueada, true);
  assert.deepEqual(cats[1].clases, []);
  assert.equal(cats[1].cantidad, 1);
  assert.equal(cats[2].origen, 'propia');
  assert.equal(cats[2].id, propia);
  assert.equal(cats[2].clases[0].youtube_id, ID1);
  // Una clase sin categoría válida aparece en "Mis clases", al final.
  s.db.prepare("INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, orden) VALUES (1, 'propia:borrada', 'Suelta', ?, 0)").run(ID3);
  const ult = (await get(s)).json.categorias.at(-1);
  assert.equal(ult.ref, 'mis-clases');
  assert.equal(ult.origen, 'auto');
  assert.equal(ult.id, null);
  assert.deepEqual(ult.clases.map(c => c.titulo), ['Suelta']);
});

test('una propia en categoria pro bloqueada aparece en Mis clases', async () => {
  const { s } = await servidor({ plan: 'gratis' });
  s.db.prepare("INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, orden) VALUES (1, ?, 'En pro', ?, 0)").run(`rumbo:${UUID_B}`, ID1);
  const cats = (await get(s)).json.categorias;
  const pro = cats.find(c => c.ref === `rumbo:${UUID_B}`);
  assert.equal(pro.bloqueada, true);
  assert.deepEqual(pro.clases, []);
  const mis = cats.find(c => c.ref === 'mis-clases');
  assert.deepEqual(mis.clases.map(c => c.titulo), ['En pro']);
});

test('al pasar a pro vuelve a su categoria', async () => {
  const { s } = await servidor({ plan: 'gratis' });
  s.db.prepare("INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, orden) VALUES (1, ?, 'En pro', ?, 0)").run(`rumbo:${UUID_B}`, ID1);
  guardar(s.db, 'plan', 'pro');
  const cats = (await get(s)).json.categorias;
  assert.equal(cats.find(c => c.ref === 'mis-clases'), undefined);
  const pro = cats.find(c => c.ref === `rumbo:${UUID_B}`);
  assert.deepEqual(pro.clases.map(c => [c.origen, c.titulo]), [['rumbo', 'Cardio 1'], ['propia', 'En pro']]);
});

test('POST clase con link invalido → 400 con el texto', async () => {
  const { s } = await servidor();
  const cat = await nuevaCategoria(s, 'X');
  const r = await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: 'https://ejemplo.com/x', titulo: 'T' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, MENSAJE_LINK);
  const ok = await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: '  T  ', minutos: 12 });
  assert.equal(ok.status, 201);
  assert.equal(s.db.prepare('SELECT titulo FROM mis_clases WHERE uid = ?').get(ok.json.id).titulo, 'T');
  const mal = await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: 'propia:zzz', link: link(ID1), titulo: 'T' });
  assert.equal(mal.status, 400);
  assert.equal(mal.json.error, 'Esa categoría no existe');
  assert.equal((await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: 'T', minutos: 0 })).status, 400);
});

test('clases de otra persona no se ven ni se editan (404)', async () => {
  const { s } = await servidor();
  s.db.prepare("INSERT INTO personas (nombre, color, creada) VALUES ('Ana', '#fff', 'x')").run();
  const cat = await nuevaCategoria(s, 'Mía', 1);
  const cl = (await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: 'Mía' }, 1)).json.id;
  assert.equal((await get(s, '/api/clases', 2)).json.categorias.some(c => c.ref === `propia:${cat}`), false);
  assert.equal((await mandar(s, 'PATCH', `/api/clases/mias/clases/${cl}`, { titulo: 'X' }, 2)).status, 404);
  assert.equal((await mandar(s, 'DELETE', `/api/clases/mias/clases/${cl}`, undefined, 2)).status, 404);
  assert.equal((await mandar(s, 'PATCH', `/api/clases/mias/categorias/${cat}`, { nombre: 'X' }, 2)).status, 404);
  assert.equal((await mandar(s, 'DELETE', `/api/clases/mias/categorias/${cat}`, undefined, 2)).status, 404);
  assert.equal((await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: 'T' }, 2)).status, 400);
});

test('borrar categoria propia borra sus clases', async () => {
  const { s } = await servidor();
  const cat = await nuevaCategoria(s, 'A borrar');
  const otra = await nuevaCategoria(s, 'Queda');
  await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: 'Uno' });
  await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${otra}`, link: link(ID2), titulo: 'Dos' });
  assert.equal((await mandar(s, 'DELETE', `/api/clases/mias/categorias/${cat}`)).status, 200);
  assert.deepEqual(s.db.prepare('SELECT titulo FROM mis_clases').all().map(f => f.titulo), ['Dos']);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM sync_borrados WHERE tipo = 'clase'").get().n, 1);
});

test('admin false → 403 sin llamar a escribirClases', async () => {
  const { s, cliente } = await servidor({ admin: false });
  const r = await mandar(s, 'POST', '/api/clases/rumbo/categorias', { nombre: 'Nueva', pro: false });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'Solo la cuenta de Rumbo Fit puede cambiar estas clases');
  assert.equal(cliente.llamadas.length, 0);
});

test('admin true → reenvía a escribirClases con tabla/método/id correctos e invalida la cache', async () => {
  const { s, cliente } = await servidor({ admin: true });
  await get(s);
  assert.equal((await mandar(s, 'POST', '/api/clases/rumbo/categorias', { nombre: 'Nueva', pro: true })).status, 201);
  assert.equal((await mandar(s, 'PATCH', `/api/clases/rumbo/categorias/${UUID_A}`, { nombre: 'Yoga 2', orden: 5 })).status, 200);
  assert.equal((await mandar(s, 'DELETE', `/api/clases/rumbo/categorias/${UUID_A}`)).status, 200);
  assert.equal((await mandar(s, 'POST', '/api/clases/rumbo/videos', { categoria_id: UUID_A, link: link(ID1), titulo: 'V', minutos: 9 })).status, 201);
  assert.equal((await mandar(s, 'PATCH', '/api/clases/rumbo/videos/v1', { titulo: 'V2', link: link(ID2) })).status, 200);
  assert.equal((await mandar(s, 'DELETE', '/api/clases/rumbo/videos/v1')).status, 200);
  assert.deepEqual(cliente.llamadas.map(l => [l.metodo, l.tabla, l.id ?? null]), [
    ['POST', 'clases_categorias', null], ['PATCH', 'clases_categorias', UUID_A], ['DELETE', 'clases_categorias', UUID_A],
    ['POST', 'clases_videos', null], ['PATCH', 'clases_videos', 'v1'], ['DELETE', 'clases_videos', 'v1'],
  ]);
  assert.deepEqual(cliente.llamadas[0].cuerpo, { nombre: 'Nueva', pro: true, orden: 3 });
  assert.deepEqual(cliente.llamadas[1].cuerpo, { nombre: 'Yoga 2', orden: 5 });
  assert.deepEqual(cliente.llamadas[3].cuerpo, { categoria_id: UUID_A, titulo: 'V', youtube_id: ID1, minutos: 9, orden: 2 });
  assert.deepEqual(cliente.llamadas[4].cuerpo, { titulo: 'V2', youtube_id: ID2 });
  // La cache se invalidó: la nube cambia y la lectura siguiente la ve sin ?refrescar.
  cliente.nube = [];
  assert.deepEqual((await get(s)).json.categorias, []);
});

test('plan_requerido de la nube → 403 con el texto', async () => {
  const cliente = clienteFalso();
  cliente.error = new ErrorSupabase('plan_requerido', 'no', { estado: 403 });
  const { s } = await servidor({ cliente, admin: true });
  const r = await mandar(s, 'DELETE', `/api/clases/rumbo/categorias/${UUID_A}`);
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'Solo la cuenta de Rumbo Fit puede cambiar estas clases');
  cliente.error = new ErrorSupabase('sin_red', 'sin red');
  const r2 = await mandar(s, 'DELETE', `/api/clases/rumbo/categorias/${UUID_A}`);
  assert.equal(r2.status, 503);
  assert.equal(r2.json.error, 'Sin conexión');
});

test('PATCH/DELETE de Rumbo con respuesta vacía de la nube → 404', async () => {
  const cliente = clienteFalso();
  cliente.filas = [];
  const { s } = await servidor({ cliente, admin: true });
  assert.equal((await mandar(s, 'PATCH', `/api/clases/rumbo/categorias/${UUID_A}`, { nombre: 'X' })).status, 404);
  assert.equal((await mandar(s, 'DELETE', `/api/clases/rumbo/categorias/${UUID_A}`)).status, 404);
  assert.equal((await mandar(s, 'PATCH', '/api/clases/rumbo/videos/v1', { titulo: 'X' })).status, 404);
  const r = await mandar(s, 'DELETE', '/api/clases/rumbo/videos/v1');
  assert.equal(r.status, 404);
  assert.equal(r.json.error, 'No existe');
});

test('DELETE de una clase propia responde { ok: true }', async () => {
  const { s } = await servidor();
  const cat = await nuevaCategoria(s, 'C');
  const id = (await mandar(s, 'POST', '/api/clases/mias/clases', { categoria_ref: `propia:${cat}`, link: link(ID1), titulo: 'Uno' })).json.id;
  const r = await mandar(s, 'DELETE', `/api/clases/mias/clases/${id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
});

test('terminar guarda sesión "Clase: X" con duración y llama alFinalizar', async () => {
  const { s } = await servidor();
  const r = await mandar(s, 'POST', '/api/clases/terminar', { origen: 'rumbo', id: 'v1', titulo: 'Yoga A', segundos: 600 });
  assert.equal(r.status, 201);
  const f = s.db.prepare('SELECT * FROM sesiones WHERE id = ?').get(r.json.sesion_id);
  assert.equal(f.titulo, 'Clase: Yoga A');
  assert.equal(f.estado, 'finalizada');
  assert.equal(f.duracion, 600);
  assert.equal(f.persona_id, 1);
  assert.equal(Date.parse(f.fin) - Date.parse(f.fecha), 600_000);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM series_hechas WHERE sesion_id = ?').get(f.id).n, 0);
});

test('terminar llama a alFinalizar y no falla si alFinalizar lanza', async () => {
  const { s } = await servidor();
  for (const lanza of [false, true]) {
    let avisos = 0;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.persona = 1; next(); });
    app.use('/api/clases', clasesRouter(s.db, { clasesRumbo: { leer: async () => ({ categorias: [], sin_conexion: false }), invalidar() {} }, cliente: null, alFinalizar: () => { avisos += 1; if (lanza) throw new Error('x'); } }));
    const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/clases/terminar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ origen: 'propia', id: 'u', titulo: 'Z', segundos: 30 }) });
      assert.equal(res.status, 201);
      assert.equal(avisos, 1);
    } finally { srv.close(); }
  }
});

test('terminar con segundos 0 o titulo vacío → 400', async () => {
  const { s } = await servidor();
  for (const b of [{ segundos: 0, titulo: 'X' }, { segundos: 21601, titulo: 'X' }, { segundos: 1.5, titulo: 'X' }, { segundos: 60, titulo: '  ' }, { segundos: 60, titulo: 'x'.repeat(101) }]) {
    assert.equal((await mandar(s, 'POST', '/api/clases/terminar', { origen: 'propia', id: 'a', ...b })).status, 400);
  }
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM sesiones').get().n, 0);
});

test('GET /youtube/:id devuelve titulo o null', async () => {
  const fetchFn = async url => (String(url).includes(ID1)
    ? { status: 200, json: async () => ({ title: 'Un título' }) }
    : { status: 404, json: async () => ({}) });
  const { s } = await servidor({ fetchFn });
  assert.deepEqual((await get(s, `/api/clases/youtube/${ID1}`)).json, { titulo: 'Un título' });
  assert.deepEqual((await get(s, `/api/clases/youtube/${ID2}`)).json, { titulo: null });
  assert.equal((await get(s, '/api/clases/youtube/corto')).status, 400);
});
