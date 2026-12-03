import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { servidorDePrueba } from './helpers.js';
import { cargarCatalogo, GONDOLAS } from '../server/nutricion/catalogo.js';
import { TITULOS_GONDOLA, cantidadCompra, listaCompras } from '../server/nutricion/compras.js';

// Miércoles 2 de diciembre de 2026 al mediodía; su lunes es 2026-11-30.
const AHORA = new Date(2026, 11, 2, 12, 0, 0);
const LUNES = '2026-11-30';
const catalogo = cargarCatalogo();
let s;
before(async () => { s = await servidorDePrueba({ ahora: () => AHORA }); });
after(() => s.cerrar());

const api = (id, ruta, init = {}) => s.pedir('/api/nutricion' + ruta, { ...init, headers: { 'X-Persona': String(id), ...init.headers } });
const base = (id, ruta, init = {}) => s.pedir(ruta, { ...init, headers: { 'X-Persona': String(id), ...init.headers } });
const DATOS = { objetivo: 'bajar_grasa', ritmo: 0.25, momentos: ['desayuno', 'almuerzo', 'merienda', 'cena'], aviso_aceptado: '2026-12-01T15:00:00.000Z',
  condicion: false, embarazo: false, completo: true };
async function persona(nombre, { plan = true, datos = DATOS } = {}) {
  const id = (await s.pedir('/api/personas', { method: 'POST', body: { nombre } })).json.id;
  await base(id, '/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'mujer', actividad: 'moderado' } });
  await base(id, '/api/medidas', { method: 'POST', body: { fecha: '2026-12-01', peso_kg: 70 } });
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos } })).status, 200);
  if (plan) assert.equal((await api(id, '/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
  return id;
}

const A = (id, nombre, compra) => ({ id, nombre, compra });
const arroz = A('arroz', 'Arroz blanco (cocido)', { gondola: 'almacen', factor: 0.4, unidad: 'g', paso: 100, nombre: 'Arroz', envase: { texto: 'paquete de 1 kg', g: 1000 } });
const peso = A('peso', 'Harina', { gondola: 'almacen', factor: 1, unidad: 'g', paso: 100 });
const leche = A('leche', 'Leche entera', { gondola: 'lacteos', factor: 1, unidad: 'ml', paso: 500, ml_por_g: 0.97, envase: { texto: 'sachet de 1 L', g: 1000 } });
const huevo = A('huevo', 'Huevo', { gondola: 'lacteos', factor: 1, unidad: 'u', paso: 1, nombre: 'Huevos', g_unidad: 50 });
const tomate = A('tomate', 'Tomate', { gondola: 'verduleria', factor: 1, unidad: 'u', paso: 1, g_unidad: 150 });
const aceite = A('aceite', 'Aceite de oliva', { gondola: 'almacen', despensa: true });

test('TITULOS_GONDOLA tiene un título por góndola', () => {
  assert.deepEqual(Object.keys(TITULOS_GONDOLA), GONDOLAS);
  assert.equal(TITULOS_GONDOLA.almacen, 'Almacén');
});

test('cantidadCompra: peso con conversión a crudo y envase', () => {
  assert.deepEqual(cantidadCompra(900, arroz), { cantidad_texto: '400 g (en crudo)', detalle_texto: '1 paquete de 1 kg' });
});

test('cantidadCompra: mínimo comprable y kg con una cifra decimal hacia arriba', () => {
  assert.deepEqual(cantidadCompra(30, peso), { cantidad_texto: '100 g' });
  assert.deepEqual(cantidadCompra(2420, peso), { cantidad_texto: '2,5 kg' });
  assert.equal(cantidadCompra(1000, peso).cantidad_texto, '1 kg');
  assert.equal(cantidadCompra(1500, peso).cantidad_texto, '1,5 kg');
  const fino = A('fino', 'Fino', { gondola: 'almacen', factor: 1, unidad: 'g', paso: 50 });
  assert.equal(cantidadCompra(1250, fino).cantidad_texto, '1,3 kg');
  assert.equal(cantidadCompra(250, A('f', 'F', { gondola: 'almacen', factor: 0.4, unidad: 'g', paso: 100 })).cantidad_texto, '100 g'); // sin ruido de coma flotante
});

test('cantidadCompra: líquidos en ml y L con envase', () => {
  assert.deepEqual(cantidadCompra(1500, leche), { cantidad_texto: '1,5 L', detalle_texto: '2 × sachet de 1 L' });
  assert.deepEqual(cantidadCompra(100, leche), { cantidad_texto: '500 ml', detalle_texto: '1 sachet de 1 L' });
});

test('cantidadCompra: unidades, con peso aproximado solo en verdulería', () => {
  assert.deepEqual(cantidadCompra(260, huevo), { cantidad_texto: '6' });
  assert.deepEqual(cantidadCompra(400, tomate), { cantidad_texto: '3', detalle_texto: '~450 g' });
  assert.equal(cantidadCompra(10, tomate).cantidad_texto, '1');
});

test('cantidadCompra: el envase gana sobre el peso aproximado en unidades', () => {
  const lata = A('lata', 'Atún', { gondola: 'verduleria', factor: 1, unidad: 'u', paso: 1, g_unidad: 170, envase: { texto: 'lata de 170 g', g: 170 } });
  assert.deepEqual(cantidadCompra(300, lata), { cantidad_texto: '2', detalle_texto: '2 × lata de 170 g' });
});

test('cantidadCompra recorre los 117 alimentos sin romper', () => {
  assert.equal(catalogo.alimentos.size, 117);
  for (const a of catalogo.alimentos.values()) {
    if (a.compra.despensa) continue;
    const r = cantidadCompra(100, a);
    assert.ok(r.cantidad_texto && !/^0,/.test(r.cantidad_texto) && !/NaN/.test(r.cantidad_texto + (r.detalle_texto ?? '')), `${a.id}: ${JSON.stringify(r)}`);
  }
});

const cat = new Map([arroz, huevo, tomate, aceite, A('naranja', 'Naranja', { gondola: 'verduleria', factor: 1, unidad: 'u', paso: 1, nombre: 'Naranja', g_unidad: 200 }),
  A('nioquis', 'Ñoquis', { gondola: 'verduleria', factor: 1, unidad: 'g', paso: 100, nombre: 'Ñoquis' }),
  A('nueces', 'Nueces', { gondola: 'verduleria', factor: 1, unidad: 'g', paso: 100, nombre: 'Nueces' })].map(a => [a.id, a]));
const comida = items => ({ momento: 'almuerzo', items: items.map(([alimento_id, g]) => ({ alimento_id, g })) });
const dia = (fecha, ...items) => ({ fecha, comidas: [comida(items)] });

test('listaCompras suma por alimento y respeta el orden de góndolas', () => {
  const dias = [{ fecha: '2026-11-30', comidas: [comida([['arroz', 150], ['huevo', 100]]), comida([['arroz', 200]])] }];
  const r = listaCompras(dias, cat, '2026-11-30');
  assert.equal(r.dias, 1);
  assert.deepEqual(r.gondolas.map(g => g.gondola), ['lacteos', 'almacen']);
  assert.equal(r.gondolas[1].titulo, 'Almacén');
  const it = r.gondolas[1].items;
  assert.equal(it.length, 1);
  assert.equal(it[0].gramos_plan, 350);
  assert.equal(it[0].nombre, 'Arroz');
  assert.equal(it[0].alimento_id, 'arroz');
  assert.equal(it[0].cantidad_texto, '200 g (en crudo)');
});

test('listaCompras ordena sin acentos dentro de la góndola', () => {
  const r = listaCompras([dia('2026-11-30', ['nueces', 50], ['nioquis', 50], ['naranja', 50])], cat, '2026-11-30');
  assert.deepEqual(r.gondolas.find(g => g.gondola === 'verduleria').items.map(i => i.nombre), ['Naranja', 'Ñoquis', 'Nueces']);
});

test('listaCompras manda la despensa aparte, solo con id y nombre', () => {
  const r = listaCompras([dia('2026-11-30', ['aceite', 15], ['arroz', 100])], cat, '2026-11-30');
  assert.deepEqual(r.despensa, [{ alimento_id: 'aceite', nombre: 'Aceite de oliva' }]);
  assert.ok(!r.gondolas.flatMap(g => g.items).some(i => i.alimento_id === 'aceite'));
});

test('listaCompras con desde excluye los días anteriores', () => {
  const dias = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].map((f, i) => dia(f, ['arroz', 100 + i]));
  const r = listaCompras(dias, cat, '2026-12-02');
  assert.equal(r.dias, 5);
  assert.equal(r.gondolas[0].items[0].gramos_plan, 102 + 103 + 104 + 105 + 106);
});

test('listaCompras: un alimento que ya no está en el catálogo cae en Almacén con paso 50', () => {
  const r = listaCompras([dia('2026-11-30', ['fantasma', 120])], cat, '2026-11-30');
  assert.deepEqual(r.gondolas.map(g => g.gondola), ['almacen']);
  assert.equal(r.gondolas[0].items[0].alimento_id, 'fantasma');
  assert.equal(r.gondolas[0].items[0].cantidad_texto, '150 g');
  assert.equal(r.gondolas[0].items[0].gramos_plan, 120);
});

test('listaCompras: nombre del item sin catálogo y sin góndolas vacías', () => {
  const d = { fecha: '2026-11-30', comidas: [{ momento: 'cena', items: [{ alimento_id: 'x', nombre: 'Algo viejo', g: 60 }] }] };
  const r = listaCompras([d], cat, '2026-11-30');
  assert.equal(r.gondolas[0].items[0].nombre, 'Algo viejo');
  assert.deepEqual(listaCompras([], cat, '2026-11-30'), { dias: 0, gondolas: [], despensa: [] });
});

// ---- API ----
const sumas = (dias, desde = LUNES) => {
  const m = {};
  for (const d of dias) if (d.fecha >= desde) for (const c of d.comidas) for (const it of c.items) m[it.alimento_id] = (m[it.alimento_id] ?? 0) + it.g;
  return m;
};

test('GET /compras: gramos_plan coincide con la suma del plan', async () => {
  const id = await persona('Compras');
  const plan = (await api(id, `/planes/${LUNES}`)).json;
  const r = await api(id, `/compras?semana=${LUNES}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.semana, LUNES);
  assert.equal(r.json.desde, LUNES);
  assert.equal(r.json.dias, 7);
  const lista = {};
  for (const g of r.json.gondolas) for (const it of g.items) lista[it.alimento_id] = it.gramos_plan;
  const esperado = sumas(plan.dias);
  for (const [k, v] of Object.entries(esperado)) {
    if (catalogo.alimentos.get(k)?.compra.despensa) continue;
    assert.equal(lista[k], Math.round(v), k);
  }
  assert.deepEqual(r.json.gondolas.map(g => g.gondola), GONDOLAS.filter(g => r.json.gondolas.some(x => x.gondola === g)));
  const d = await api(id, `/compras?semana=${LUNES}&desde=2026-12-02`);
  assert.equal(d.status, 200);
  assert.equal(d.json.dias, 5);
});

test('GET /compras: errores', async () => {
  const sin = await persona('SinPlanCompras', { plan: false });
  const r = await api(sin, `/compras?semana=${LUNES}`);
  assert.equal(r.status, 404);
  assert.equal(r.json.error, 'Todavía no armaste el plan de esa semana');
  assert.equal((await api(sin, '/compras?semana=2026-12-02')).status, 400);
  assert.equal((await api(sin, '/compras')).json.error, 'La semana debe ser AAAA-MM-DD y caer en lunes');
  const id = await persona('DesdeMalo');
  for (const desde of ['xx', '2026-11-29', '2026-12-07']) {
    const e = await api(id, `/compras?semana=${LUNES}&desde=${desde}`);
    assert.equal(e.status, 400, desde);
    assert.equal(e.json.error, 'La fecha desde tiene que caer dentro de esa semana');
  }
});

test('GET /compras: bloqueada o con cuestionario incompleto', async () => {
  const id = await persona('BloqueadaCompras');
  await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, embarazo: true } } });
  const r = await api(id, `/compras?semana=${LUNES}`);
  assert.equal(r.status, 409);
  assert.ok(r.json.motivo);
  assert.equal(r.json.gondolas, undefined);
  const q = await persona('IncompletaCompras');
  await api(q, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, completo: false } } });
  const e = await api(q, `/compras?semana=${LUNES}`);
  assert.equal(e.status, 400);
  assert.deepEqual(e.json.faltan, ['cuestionario']);
});

test('cantidadCompra con el catálogo real: un pote de yogur de 190 g es 1 pote', () => {
  const yogur = catalogo.alimentos.get('yogur-entero');
  const r = cantidadCompra(190, yogur);
  assert.equal(r.detalle_texto, '1 pote de 190 g');
  assert.equal(r.cantidad_texto, '190 g');
});
