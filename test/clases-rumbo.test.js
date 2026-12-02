import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { guardar, leer } from '../server/sync/motor.js';
import { crearClasesRumbo, aplicarCandado } from '../server/clases/rumbo.js';

const FILAS = [
  { id: 'c1', nombre: 'Yoga', pro: false, orden: 1, clases_videos: [
    { id: 'v2', titulo: 'B', youtube_id: 'bbbbbbbbbbb', minutos: 20, orden: 2 },
    { id: 'v1', titulo: 'A', youtube_id: 'aaaaaaaaaaa', minutos: 10, orden: 1 }] },
  { id: 'c2', nombre: 'Fuerza', pro: true, orden: 2, clases_videos: [
    { id: 'v3', titulo: 'C', youtube_id: 'ccccccccccc', minutos: 30, orden: 1 },
    { id: 'v4', titulo: 'D', youtube_id: 'ddddddddddd', minutos: 15, orden: 2 }] },
];
const MIN = 60_000;

function montar({ falla = false, cliente } = {}) {
  const db = openDb(':memory:');
  let t = 1_000_000;
  let pedidos = 0;
  let cae = falla;
  const nube = cliente === undefined ? { clasesPublicas: async () => { pedidos++; if (cae) throw new Error('sin red'); return FILAS; } } : cliente;
  const rumbo = crearClasesRumbo({ db, cliente: nube, ahora: () => new Date(t) });
  return { db, rumbo, pedidos: () => pedidos, avanzar: (ms) => { t += ms; }, caer: (v) => { cae = v; } };
}

test('primera lectura baja y guarda la foto', async () => {
  const { db, rumbo, pedidos } = montar();
  const r = await rumbo.leer();
  assert.equal(pedidos(), 1);
  assert.equal(r.sin_conexion, false);
  assert.equal(r.categorias.length, 2);
  assert.deepEqual(r.categorias[0].videos.map(v => v.id), ['v1', 'v2']);
  assert.deepEqual(Object.keys(r.categorias[0]).sort(), ['id', 'nombre', 'orden', 'pro', 'videos']);
  const foto = JSON.parse(leer(db, 'clases_rumbo'));
  assert.ok(foto.fecha);
  assert.equal(foto.categorias.length, 2);
});

test('descarta videos de Rumbo con un youtube_id inválido', async () => {
  const filas = [{ id: 'c1', nombre: 'Y', pro: false, orden: 1, clases_videos: [
    { id: 'v1', titulo: 'ok', youtube_id: 'aaaaaaaaaaa', minutos: 1, orden: 1 },
    { id: 'v2', titulo: 'corto', youtube_id: 'abc', minutos: 1, orden: 2 },
    { id: 'v3', titulo: 'raro', youtube_id: 'aaaaa aaaaa', minutos: 1, orden: 3 },
    { id: 'v4', titulo: 'nulo', youtube_id: null, minutos: 1, orden: 4 }] }];
  const { rumbo } = montar({ cliente: { clasesPublicas: async () => filas } });
  assert.deepEqual((await rumbo.leer()).categorias[0].videos.map(v => v.id), ['v1']);
});

test('dentro de 10 min no vuelve a pedir', async () => {
  const { rumbo, pedidos, avanzar } = montar();
  await rumbo.leer();
  avanzar(9 * MIN);
  const r = await rumbo.leer();
  assert.equal(pedidos(), 1);
  assert.equal(r.categorias.length, 2);
});

test('despues de 10 min o con refrescar vuelve a pedir', async () => {
  const { rumbo, pedidos, avanzar } = montar();
  await rumbo.leer();
  avanzar(10 * MIN + 1);
  await rumbo.leer();
  assert.equal(pedidos(), 2);
  await rumbo.leer({ refrescar: true });
  assert.equal(pedidos(), 3);
});

test('invalidar fuerza la proxima lectura a pedir', async () => {
  const { rumbo, pedidos } = montar();
  await rumbo.leer();
  rumbo.invalidar();
  await rumbo.leer();
  assert.equal(pedidos(), 2);
  await rumbo.leer();
  assert.equal(pedidos(), 2);
});

test('si la nube falla usa la foto y marca sin_conexion', async () => {
  const { rumbo, avanzar, caer } = montar();
  await rumbo.leer();
  avanzar(11 * MIN);
  caer(true);
  const r = await rumbo.leer();
  assert.equal(r.sin_conexion, true);
  assert.equal(r.categorias.length, 2);
});

test('sin foto y sin red: lista vacia y sin_conexion true', async () => {
  const { rumbo } = montar({ falla: true });
  assert.deepEqual(await rumbo.leer(), { categorias: [], sin_conexion: true });
});

test('sin cliente: lista vacia y sin_conexion false', async () => {
  const { rumbo } = montar({ cliente: null });
  assert.deepEqual(await rumbo.leer(), { categorias: [], sin_conexion: false });
});

async function categorias() {
  const { rumbo } = montar();
  return (await rumbo.leer()).categorias;
}

test('aplicarCandado con plan gratis: la pro queda bloqueada, sin videos y con cantidad', async () => {
  const db = openDb(':memory:');
  guardar(db, 'plan', 'gratis');
  const [libre, pro] = aplicarCandado(await categorias(), { db });
  assert.equal(pro.bloqueada, true);
  assert.deepEqual(pro.videos, []);
  assert.equal(pro.cantidad, 2);
  assert.equal(libre.bloqueada, false);
  assert.equal(libre.videos.length, 2);
  assert.equal(libre.cantidad, 2);
});

test('aplicarCandado sin plan guardado bloquea la pro', async () => {
  const db = openDb(':memory:');
  assert.equal(aplicarCandado(await categorias(), { db })[1].bloqueada, true);
});

test('aplicarCandado con plan pro o admin desbloquea', async () => {
  const pro = openDb(':memory:');
  guardar(pro, 'plan', 'pro');
  const a = aplicarCandado(await categorias(), { db: pro })[1];
  assert.equal(a.bloqueada, false);
  assert.equal(a.videos.length, 2);
  const admin = openDb(':memory:');
  guardar(admin, 'plan', 'gratis');
  guardar(admin, 'admin', '1');
  assert.equal(aplicarCandado(await categorias(), { db: admin })[1].bloqueada, false);
});

test('una foto con fecha futura se considera vencida', async () => {
  const { db, rumbo, pedidos } = montar();
  guardar(db, 'clases_rumbo', JSON.stringify({ fecha: new Date(1_000_000 + 60 * MIN).toISOString(), categorias: [] }));
  const r = await rumbo.leer();
  assert.equal(pedidos(), 1);
  assert.equal(r.categorias.length, 2);
});
