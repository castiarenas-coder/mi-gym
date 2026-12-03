import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { servidorDePrueba } from './helpers.js';
import { NOMBRE_MOMENTO, TIPO_ORIGEN, nombreArchivo, registroACsv } from '../server/nutricion/exportar.js';

const BOM = '﻿';
const ENCABEZADO = 'fecha;momento;tipo;nombre;cantidad;unidad;gramos;kcal;proteinas_g;carbohidratos_g;grasas_g;agua_ml';
const fila = (extra = {}) => ({ id: 1, fecha: '2026-12-02', momento: 'almuerzo', origen: 'alimento', nombre: 'Arroz', cantidad: 100, unidad: 'g',
  gramos: 100, kcal: 130, prot: 2.7, carb: 28, grasa: 0.3, ml: null, ...extra });

// ---- Puras ----
test('los nombres de momento y de tipo son los del spec', () => {
  assert.deepEqual(NOMBRE_MOMENTO, { desayuno: 'Desayuno', colacion_manana: 'Colación de la mañana', almuerzo: 'Almuerzo', merienda: 'Merienda', cena: 'Cena', colacion_noche: 'Colación de la noche' });
  assert.deepEqual(TIPO_ORIGEN, { plan: 'Del plan', cambio: 'Cambio', alimento: 'Alimento', propio: 'Mío', agua: 'Agua' });
});

test('registro vacío: BOM + encabezado + CRLF', () => {
  assert.equal(registroACsv([]), `${BOM}${ENCABEZADO}\r\n`);
});

test('números con coma decimal y null vacío', () => {
  const csv = registroACsv([fila({ cantidad: 150.5, gramos: 150.5, kcal: 195.8, prot: null, carb: 0 })]);
  assert.equal(csv, `${BOM}${ENCABEZADO}\r\n2026-12-02;Almuerzo;Alimento;Arroz;150,5;g;150,5;195,8;;0;0,3;\r\n`);
});

test('la unidad porcion sale como porción y sin unidad queda vacía', () => {
  const l = registroACsv([fila({ unidad: 'porcion', cantidad: 2 }), fila({ id: 2, unidad: null, cantidad: null, gramos: null })]).split('\r\n');
  assert.ok(l[1].includes(';2;porción;'));
  assert.ok(l[2].includes('Arroz;;;;130;'));
});

test('texto con ; y comillas va entre comillas con las internas duplicadas', () => {
  const csv = registroACsv([fila({ nombre: 'Tarta; "casera"' })]);
  assert.ok(csv.includes(';"Tarta; ""casera""";'));
});

test('texto con salto de línea va entre comillas', () => {
  assert.ok(registroACsv([fila({ nombre: 'a\nb' })]).includes(';"a\nb";'));
});

test('fórmulas: un texto que empieza con = + - @ lleva apóstrofo delante', () => {
  const csv = registroACsv([fila({ nombre: '=SUMA(A1)' }), fila({ id: 2, nombre: '-mitad' }), fila({ id: 3, nombre: '+1' }), fila({ id: 4, nombre: '@x' })]);
  assert.ok(csv.includes(";'=SUMA(A1);"));
  assert.ok(csv.includes(";'-mitad;"));
  assert.ok(csv.includes(";'+1;"));
  assert.ok(csv.includes(";'@x;"));
});

test('el apóstrofo se aplica antes del entrecomillado', () => {
  assert.ok(registroACsv([fila({ nombre: '=A;B' })]).includes(`;"'=A;B";`));
});

test('el agua completa solo fecha, tipo y agua_ml', () => {
  const csv = registroACsv([{ id: 5, fecha: '2026-12-02', momento: null, origen: 'agua', nombre: 'Agua', cantidad: null, unidad: null, gramos: null, kcal: 0, prot: null, carb: null, grasa: null, ml: 250 }]);
  assert.equal(csv.split('\r\n')[1], '2026-12-02;;Agua;;;;;;;;;250');
});

test('orden: fecha, luego momento, luego id; sin momento al final', () => {
  const csv = registroACsv([
    fila({ id: 1, fecha: '2026-12-02', momento: 'cena', nombre: 'D2cena' }),
    fila({ id: 2, fecha: '2026-12-02', momento: null, origen: 'agua', nombre: 'Agua', ml: 250 }),
    fila({ id: 3, fecha: '2026-12-02', momento: 'desayuno', nombre: 'D2des' }),
    fila({ id: 4, fecha: '2026-12-01', momento: 'cena', nombre: 'D1cena' }),
    fila({ id: 6, fecha: '2026-12-02', momento: 'desayuno', nombre: 'D2des-b' }),
    fila({ id: 5, fecha: '2026-12-02', momento: 'desayuno', nombre: 'D2des-a' }),
  ]);
  const nombres = csv.split('\r\n').slice(1, 7).map(l => l.split(';')[3]);
  assert.deepEqual(nombres, ['D1cena', 'D2des', 'D2des-a', 'D2des-b', 'D2cena', '']);
});

test('nombreArchivo usa el nombre sin acentos y con guiones', () => {
  assert.equal(nombreArchivo('José María', '2026-12-03'), 'rumbo-fit-registro-jose-maria-2026-12-03.csv');
  assert.equal(nombreArchivo('!!!', '2026-12-03'), 'rumbo-fit-registro-persona-2026-12-03.csv');
  assert.equal(nombreArchivo('  --Ana--  ', '2026-12-03'), 'rumbo-fit-registro-ana-2026-12-03.csv');
});

// ---- API ----
const AHORA = new Date(2026, 11, 3, 12, 0, 0);
let s;
before(async () => { s = await servidorDePrueba({ ahora: () => AHORA }); });
after(() => s.cerrar());

const crear = async nombre => (await s.pedir('/api/personas', { method: 'POST', body: { nombre } })).json.id;
const reg = (id, body) => s.pedir('/api/nutricion/registro', { method: 'POST', headers: { 'X-Persona': String(id) }, body });
const propio = async (id, nombre) => (await s.pedir('/api/nutricion/propios', { method: 'POST', headers: { 'X-Persona': String(id) },
  body: { nombre, porcion_texto: '1 porción', kcal: 200, prot: 5, carb: 20, grasa: 8 } })).json;
// pedir() no devuelve encabezados: acá hace falta leerlos.
const exportar = (ruta, headers = {}) => fetch(s.base + '/api/nutricion/registro/exportar' + ruta, { headers: { 'x-mi-gym': '1', ...headers } });

test('descarga el CSV de la persona con los encabezados de archivo', async () => {
  const a = await crear('José María');
  const b = await crear('Otra');
  const pa = await propio(a, 'Tarta de ' + 'a');
  const pb = await propio(b, 'Ajeno');
  assert.equal((await reg(a, { fecha: '2026-12-02', origen: 'propio', momento: 'almuerzo', propio_uid: pa.uid, cantidad: 1, unidad: 'porcion' })).status, 201);
  assert.equal((await reg(a, { fecha: '2026-12-02', origen: 'agua', ml: 250 })).status, 201);
  assert.equal((await reg(b, { fecha: '2026-12-02', origen: 'propio', momento: 'cena', propio_uid: pb.uid, cantidad: 1, unidad: 'porcion' })).status, 201);
  const r = await exportar('', { 'X-Persona': String(a) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="rumbo-fit-registro-jose-maria-2026-12-03\.csv"$/);
  const bytes = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM UTF-8 (fetch.text() lo descarta, por eso se miran los bytes)');
  const texto = bytes.toString('utf8');
  assert.ok(texto.startsWith(BOM + ENCABEZADO + '\r\n'));
  assert.ok(texto.includes('Tarta de a'));
  assert.ok(texto.includes('2026-12-02;;Agua;;;;;;;;;250'));
  assert.ok(!texto.includes('Ajeno'));
  assert.ok(texto.endsWith('\r\n'));
});

test('sin X-Persona, ?persona= elige a la persona (para un enlace de descarga)', async () => {
  const a = await crear('Enlace A');
  const b = await crear('Enlace B');
  const pb = await propio(b, 'Solo de B');
  await reg(b, { fecha: '2026-12-02', origen: 'propio', momento: 'cena', propio_uid: pb.uid, cantidad: 1, unidad: 'porcion' });
  const rb = await exportar(`?persona=${b}`);
  assert.equal(rb.status, 200);
  assert.ok((await rb.text()).includes('Solo de B'));
  assert.ok(!(await (await exportar(`?persona=${a}`)).text()).includes('Solo de B'));
  assert.match((await exportar(`?persona=${b}`)).headers.get('content-disposition'), /rumbo-fit-registro-enlace-b-/);
});

test('?persona= inexistente da 400', async () => {
  const r = await s.pedir('/api/nutricion/registro/exportar?persona=999');
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'La persona elegida no existe');
});

test('un POST sin encabezado y con ?persona= sigue dando 400', async () => {
  const a = await crear('Mutacion');
  const r = await s.pedir(`/api/nutricion/registro?persona=${a}`, { method: 'POST', body: { fecha: '2026-12-02', origen: 'agua', ml: 250 } });
  assert.equal(r.status, 400);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM nutricion_registro WHERE persona_id = ?').get(a).n, 0);
});
