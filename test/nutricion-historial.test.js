import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { servidorDePrueba } from './helpers.js';
import { armarHistorial } from '../server/nutricion/historial.js';

// Miércoles 2 de diciembre de 2026 al mediodía; su lunes es 2026-11-30.
const AHORA = new Date(2026, 11, 2, 12, 0, 0);
const LUNES = '2026-11-30';
const MIERCOLES = '2026-12-02';

// ---- Puras ----
const reg = (fecha, kcal, prot = 0, origen = 'libre') => ({ fecha, origen, kcal, prot, carb: 0, grasa: 0, ml: 0 });
const agua = (fecha, ml) => ({ fecha, origen: 'agua', kcal: 0, prot: 0, carb: 0, grasa: 0, ml });
const sinMeta = () => null;
const una = (hoy, registros = []) => armarHistorial({ hoy, semanas: 1, registros, metaDe: sinMeta }).semanas[0];

test('un día sin registros no está anotado y no entra al promedio', () => {
  const s = una(MIERCOLES, [reg(LUNES, 1800)]);
  assert.equal(s.dias.length, 7);
  assert.deepEqual(s.dias.map(d => d.fecha), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(s.dias[1].anotado, false);
  assert.equal(s.dias_anotados, 1);
  assert.deepEqual(s.promedio, { kcal: 1800, prot: 0 });
});

test('un día con solo agua suma los ml pero no está anotado', () => {
  const s = una(MIERCOLES, [agua(LUNES, 250), agua(LUNES, 500)]);
  assert.equal(s.dias[0].ml, 750);
  assert.equal(s.dias[0].anotado, false);
  assert.equal(s.dias_anotados, 0);
  assert.equal(s.promedio, null);
});

test('el promedio sale de los días anotados', () => {
  const s = una(MIERCOLES, [reg(LUNES, 1800, 100), reg('2026-12-01', 2000, 111)]);
  assert.equal(s.dias_anotados, 2);
  assert.deepEqual(s.promedio, { kcal: 1900, prot: 105.5 });
});

test('sin días anotados el promedio es null', () => {
  assert.equal(una(MIERCOLES).promedio, null);
});

test('con hoy miércoles, de jueves a domingo es futuro y no suma', () => {
  const s = una(MIERCOLES, [reg('2026-12-03', 900)]);
  assert.deepEqual(s.dias.map(d => d.futuro), [false, false, false, true, true, true, true]);
  assert.equal(s.dias_pasados, 3);
  assert.deepEqual(s.dias[3], { fecha: '2026-12-03', kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 0, anotado: false, futuro: true });
  assert.equal(s.dias_anotados, 0);
  assert.equal(s.promedio, null);
});

test('dias_pasados vale 1 el lunes y 7 el domingo', () => {
  assert.equal(una(LUNES).dias_pasados, 1);
  assert.equal(una('2026-12-06').dias_pasados, 7);
});

test('semanas: 3 devuelve tres semanas, de la actual a la más vieja', () => {
  const r = armarHistorial({ hoy: MIERCOLES, semanas: 3, registros: [], metaDe: sinMeta }).semanas;
  assert.deepEqual(r.map(s => s.semana), [LUNES, '2026-11-23', '2026-11-16']);
  assert.ok(r.slice(1).every(s => s.dias_pasados === 7 && s.dias.every(d => !d.futuro)));
});

test('la meta de cada semana sale de metaDe', () => {
  const r = armarHistorial({ hoy: MIERCOLES, semanas: 2, registros: [], metaDe: s => (s === LUNES ? { kcal: 1700, prot: 120 } : null) }).semanas;
  assert.deepEqual(r[0].meta, { kcal: 1700, prot: 120 });
  assert.equal(r[1].meta, null);
});

// ---- API ----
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
async function anotar(id, fecha, kcal, prot = 10) {
  const p = (await api(id, '/propios', { method: 'POST', body: { nombre: 'Algo', porcion_texto: '1 porción', kcal, prot, carb: 0, grasa: 0 } })).json;
  const r = await api(id, '/registro', { method: 'POST', body: { fecha, origen: 'propio', propio_uid: p.uid, cantidad: 1, unidad: 'porcion' } });
  assert.equal(r.status, 201);
}
const historial = (id, q = '') => api(id, '/historial' + q);

test('por defecto devuelve 8 semanas y semanas=26 devuelve 26', async () => {
  const id = await persona('Defecto', { plan: false });
  const r = await historial(id);
  assert.equal(r.status, 200);
  assert.equal(r.json.semanas.length, 8);
  assert.equal(r.json.semanas[0].semana, LUNES);
  assert.equal((await historial(id, '?semanas=26')).json.semanas.length, 26);
  assert.equal((await historial(id, '?semanas=1')).json.semanas.length, 1);
});

test('semanas fuera de rango o no entero da 400', async () => {
  const id = await persona('Rango', { plan: false });
  for (const v of ['0', '27', 'abc', '2.5', '-1', '']) {
    const r = await historial(id, `?semanas=${v}`);
    assert.equal(r.status, 400, v);
    assert.equal(r.json.error, 'semanas tiene que ser un número entre 1 y 26');
  }
});

test('con plan, la meta de la semana actual es la del plan guardado', async () => {
  const id = await persona('ConPlan');
  const plan = (await api(id, `/planes/${LUNES}`)).json;
  const r = (await historial(id)).json.semanas;
  assert.deepEqual(r[0].meta, { kcal: plan.objetivos.kcal, prot: plan.objetivos.prot });
  assert.equal(r[1].meta, null);
});

test('sin plan, la semana actual usa la meta de hoy y las pasadas no tienen', async () => {
  const id = await persona('SinPlan', { plan: false });
  const o = (await api(id, `/registro?fecha=${MIERCOLES}`)).json.objetivos;
  assert.ok(o);
  const r = (await historial(id)).json.semanas;
  assert.deepEqual(r[0].meta, { kcal: o.kcal, prot: o.prot });
  assert.equal(r[1].meta, null);
});

test('los registros llegan como días y promedios; el futuro no suma', async () => {
  const id = await persona('Dias', { plan: false });
  await anotar(id, LUNES, 1800, 100);
  await anotar(id, '2026-12-01', 2000, 110);
  await anotar(id, '2026-12-03', 700);
  await api(id, '/registro', { method: 'POST', body: { fecha: '2026-11-25', origen: 'agua', ml: 300 } });
  const r = (await historial(id)).json.semanas;
  assert.equal(r[0].dias_anotados, 2);
  assert.deepEqual(r[0].promedio, { kcal: 1900, prot: 105 });
  assert.equal(r[0].dias[3].futuro, true);
  assert.equal(r[0].dias[3].kcal, 0);
  assert.equal(r[1].dias[2].ml, 300);
  assert.equal(r[1].dias_anotados, 0);
});

test('una persona bloqueada con plan guardado ve sus días pero ninguna meta', async () => {
  const id = await persona('Bloqueada');
  assert.ok((await historial(id)).json.semanas[0].meta); // elegible: la meta del plan se ve
  await anotar(id, LUNES, 1500);
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, condicion: true } } })).status, 200);
  const r = (await historial(id)).json.semanas;
  assert.ok(r.every(x => x.meta === null));
  assert.equal(r[0].dias[0].kcal, 1500);
  assert.deepEqual(r[0].promedio, { kcal: 1500, prot: 10 });
});

test('con el cuestionario incompleto y un plan guardado antes, ninguna semana trae meta', async () => {
  const id = await persona('Incompleta');
  assert.ok((await historial(id)).json.semanas[0].meta);
  await anotar(id, LUNES, 1500);
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, completo: false } } })).status, 200);
  const r = (await historial(id)).json.semanas;
  assert.ok(r.every(x => x.meta === null));
  assert.equal(r[0].dias[0].kcal, 1500);
});

test('no se ven los registros de otra persona', async () => {
  const a = await persona('Dueña', { plan: false });
  const b = await persona('Ajena', { plan: false });
  await anotar(a, LUNES, 1800);
  const r = (await historial(b)).json.semanas;
  assert.equal(r[0].dias_anotados, 0);
  assert.equal(r[0].promedio, null);
});
